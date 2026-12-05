// Reads what the host entrypoints declare of the manifest. They are bundled as the build bundles them and evaluated in
// Node, where `vscode` is a stand-in: a definition is plain data, whatever its module touches while it loads
import { createRequire } from "node:module";
import { compileFunction } from "node:vm";

import * as z from "zod";

import { rootAliases } from "#runtime/host/root-alias.cjs";
import { EntrypointKind } from "#entrypoint/kinds.ts";
import { hostConfigFile } from "#shared/config.ts";
import type { ConfiguredExtension } from "#shared/config.ts";
import { entrypointsOf } from "#shared/entrypoints.ts";
import { writeDeclarations } from "#shared/manifest/declared.ts";
import type { Declarations } from "#shared/manifest/declared.ts";
import { importHostVite } from "#shared/vite/own-vite.ts";

import { ModuleFormat } from "./format.ts";

const ENTRY_ID = "virtual:vscode-svelte/declarations";
const RESOLVED_ID = `\0${ENTRY_ID}`;

/** Anything read, called or constructed on `vscode` is itself. */
function standIn() {
  const proxy: object = new Proxy(function () {}, {
    get(target, key) {
      if (key === Symbol.toPrimitive) {
        return () => "";
      }

      return key === "prototype" ? target.prototype : proxy;
    },
    apply: () => proxy,
    construct: () => proxy
  });
  return proxy;
}

const keybindingSchema = z.object({
  key: z.string(),
  mac: z.string().optional(),
  linux: z.string().optional(),
  win: z.string().optional(),
  when: z.string().optional()
});
const commandSchema = z.object({
  kind: z.literal(EntrypointKind.COMMAND),
  command: z.string(),
  title: z.string().optional(),
  category: z.string().optional(),
  keybinding: z.union([z.string(), keybindingSchema]).optional()
});
const settingsSchema = z.object({
  kind: z.literal(EntrypointKind.SETTINGS),
  section: z.string(),
  shape: z.record(z.string(), z.custom<z.ZodType>())
});

/** The manifest's JSON schema of one setting. */
function settingSchema({ name, schema }: { name: string; schema: z.ZodType }) {
  const json = z.toJSONSchema(schema, { io: "input" });
  delete json.$schema;

  if (json.default === undefined) {
    throw new Error(`The setting ${name} needs a default`);
  }

  return json;
}

/** A command's palette entry and shortcut, where it declares them. */
function commandDeclarations(definition: unknown) {
  const parsed = commandSchema.safeParse(definition);
  if (!parsed.success) {
    return {
      commands: [],
      keybindings: []
    };
  }

  const { command, title, category, keybinding } = parsed.data;
  const entry = title === undefined ? undefined : {
    command,
    title,
    ...(category === undefined ? {} : { category })
  };
  const keys = typeof keybinding === "string" ? { key: keybinding } : keybinding;
  const shortcut = keys === undefined ? undefined : {
    command,
    ...keys
  };
  return {
    commands: entry === undefined ? [] : [entry],
    keybindings: shortcut === undefined ? [] : [shortcut]
  };
}

/** The settings a definition declares, by full name. */
function settingDeclarations(definition: unknown) {
  const parsed = settingsSchema.safeParse(definition);
  if (!parsed.success) {
    return [];
  }

  const { section, shape } = parsed.data;
  return Object.entries(shape).map(([name, schema]) => {
    const key = `${section}.${name}`;
    return [
      key,
      settingSchema({
        name: key,
        schema
      })
    ] as const;
  });
}

/** The declarations among the entrypoints' default exports. */
function declarationsOf(definitions: readonly unknown[]) {
  const commands = definitions.map(commandDeclarations);
  return {
    commands: commands.flatMap(declared => declared.commands),
    keybindings: commands.flatMap(declared => declared.keybindings),
    settings: Object.fromEntries(definitions.flatMap(settingDeclarations))
  } satisfies Declarations;
}

async function loadDefinitions({ root, config }: ConfiguredExtension) {
  const { hosts } = entrypointsOf(root);
  const loaders = hosts.map(({ file }) => `() => import(${JSON.stringify(file.replaceAll("\\", "/"))})`);
  const vite = await importHostVite();
  const built = await vite.build({
    root,
    configFile: hostConfigFile({
      root,
      config
    }),
    logLevel: "silent",
    resolve: {
      alias: rootAliases({
        root,
        isEnabled: config.rootAlias
      }),
      tsconfigPaths: true
    },
    plugins: [
      {
        name: "vscode-svelte:declarations",
        resolveId: id => (id === ENTRY_ID ? RESOLVED_ID : undefined),
        load: id => (id === RESOLVED_ID ? `export const entrypoints = [${loaders.join(", ")}];` : undefined)
      }
    ],
    ssr: {
       noExternal: true 
    },
    build: {
      ssr: true,
      write: false,
      copyPublicDir: false,
      rollupOptions: {
        input: ENTRY_ID,
        external: ["vscode"],
        output: {
          format: ModuleFormat.CJS,
          codeSplitting: false
        }
      }
    }
  });
  const [{ output }] = z
    .tuple([z.looseObject({ output: z.tuple([z.looseObject({ code: z.string() })], z.unknown()) })])
    .parse([built].flat());
  const require = createRequire(import.meta.url);
  const bundle = {
     exports: {} 
  };
  compileFunction(output[0].code, ["require", "module", "exports"])(
    (id: string) => (id === "vscode" ? standIn() : require(id)),
    bundle,
    bundle.exports
  );
  const { entrypoints } = z.object({ entrypoints: z.array(z.custom<() => Promise<unknown>>()) }).parse(bundle.exports);
  return Promise.allSettled(entrypoints.map(load => load()));
}

/**
 * Writes what the entrypoints of the extension declare into its `package.json`; returns why it did not, for a module
 * that throws while loading would otherwise lose what it declares.
 */
export async function syncDeclarations(extension: ConfiguredExtension) {
  if (entrypointsOf(extension.root).hosts.length === 0) {
    return undefined;
  }

  const loaded = await loadDefinitions(extension);
  const failed = loaded.find(outcome => outcome.status === "rejected");
  if (failed !== undefined) {
    return `package.json keeps its declarations: an entrypoint threw while loading (${String(failed.reason)})`;
  }

  const definitions = loaded.flatMap(outcome => (outcome.status === "fulfilled" ? [Object(outcome.value).default] : []));
  writeDeclarations({
    root: extension.root,
    declared: declarationsOf(definitions)
  });
  return undefined;
}
