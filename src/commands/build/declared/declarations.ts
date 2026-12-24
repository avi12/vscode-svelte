// Reads what the host entrypoints declare of the manifest. They are bundled as the build bundles them and evaluated in
// Node, where `vscode` is a stand-in: a definition is plain data, whatever its module touches while it loads
import { realpathSync } from "node:fs";
import path from "node:path";

import * as z from "zod";

import { runBundle, standInPlugin } from "#commands/build/evaluate/bundle.ts";
import { externalsPlugin } from "#commands/build/externals/plugin.ts";
import { nodeFormatOf } from "#commands/build/format.ts";
import { runningPolyfills } from "#commands/build/polyfills/plugin.ts";
import { importMetaOfSources } from "#commands/build/syntax/import-meta.ts";
import { sloppyDependencies } from "#commands/build/syntax/sloppy-mode.ts";
import { targetByDefault } from "#commands/build/syntax/target.ts";
import { buildAwaiting } from "#commands/build/syntax/top-level-await.ts";
import { TYPESCRIPT_PLUGIN_KIND } from "#entrypoint/kinds.ts";
import { rootAliases } from "#runtime/host/root-alias.ts";
import { hostConfigFile } from "#shared/config.ts";
import type { ConfiguredExtension } from "#shared/config.ts";
import { oldestEnginesOf } from "#shared/engines/oldest-engines.ts";
import { targetsFor } from "#shared/engines/targets.ts";
import { entrypointsOf } from "#shared/entrypoints.ts";
import { MANIFEST_FILE, readManifest } from "#shared/manifest/manifest.ts";
import { writeDeclarations } from "#shared/manifest/write.ts";
import { sideEntrypointsOf, SideKind } from "#shared/side-entries.ts";
import { importAttributes, importedFileOf } from "#shared/vite/import-attributes.ts";
import { ownEffects } from "#shared/vite/own-effects.ts";
import { importHostVite } from "#shared/vite/own-vite.ts";

import { declarationsOf } from "./entries.ts";

/** The configuration `tsconfigPaths` resolves by, which is no module of the bundle. */
const TSCONFIG_FILE = "tsconfig.json";
const ENTRY_ID = "virtual:vscode-svelte/declarations";
const RESOLVED_ID = `\0${ENTRY_ID}`;

/** How long a module may take to load before the manifest is left as it is. */
const LOAD_TIMEOUT_MS = 10_000;
const MS_PER_SECOND = 1000;

/**
 * The files behind `ids`, outside `node_modules`, spelled from `root` as given: Vite resolves links, the folder
 * `vscode-dev` watches may be one.
 */
function sourceFiles({ root, ids }: { root: string; ids: Iterable<string> }) {
  const resolved = realpathSync.native(root) + path.sep;
  const files = [...ids].flatMap(id => {
    // `\0` marks a module a plugin made up; a query asks for another form of the same file
    const [name = ""] = id.split("?");
    if (!path.isAbsolute(name)) {
      return [];
    }

    const file = path.normalize(name);
    if (file.split(path.sep).includes("node_modules")) {
      return [];
    }

    return [file.startsWith(resolved) ? path.join(root, file.slice(resolved.length)) : file];
  });
  return [...new Set(files)];
}

/** The default exports' loading outcomes, and the files they were bundled from. */
async function loadDefinitions({ root, config }: ConfiguredExtension) {
  const { hosts } = entrypointsOf(root);
  // Plugins declare by default export too, under their file's name
  const plugins = sideEntrypointsOf(root).filter(({ kind }) => kind === SideKind.TYPESCRIPT_PLUGIN);
  const modules = [...hosts, ...plugins];
  const ids = new Set([path.join(root, TSCONFIG_FILE), ...modules.map(({ file }) => file)]);
  if (modules.length === 0) {
    return {
      outcomes: [],
      names: [],
      pluginNames: [],
      inputs: sourceFiles({
        root,
        ids
      })
    };
  }

  const loaders = modules.map(({ file }) => `() => import(${JSON.stringify(file.replaceAll("\\", "/"))})`);
  const vite = await importHostVite();
  // As the host bundle is, so a dependency that is left out of either loads the same way
  const { main } = readManifest({
    folder: root,
    schema: z.looseObject({ main: z.optional(z.string()) })
  });
  const format = nodeFormatOf(main);
  const built = await buildAwaiting({
    vite,
    root,
    format,
    input: ENTRY_ID,
    hasExports: true,
    optionsFor: output => ({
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
        // A dependency that needs its own files loads from where it is installed
        standInPlugin(),
        targetByDefault(targetsFor(oldestEnginesOf(root)).node),
        importAttributes({ isPage: false }),
        ownEffects(root),
        sloppyDependencies({ vite }),
        runningPolyfills(),
        importMetaOfSources(vite),
        externalsPlugin({
          listed: config.shippedDependencies,
          format
        }),
        {
          name: "vscode-svelte:declarations",
          resolveId: id => (id === ENTRY_ID ? RESOLVED_ID : undefined),
          load: id => (id === RESOLVED_ID ? `export const entrypoints = [${loaders.join(", ")}];` : undefined),
          configResolved({ configFileDependencies }) {
            for (const file of configFileDependencies) {
              ids.add(file);
            }
          },
          // The whole graph: a module that only re-exports is in no chunk
          buildEnd() {
            for (const id of this.getModuleIds()) {
              ids.add(importedFileOf(id));
            }
          }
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
          input: output.input,
          // The second pass over a module that awaits something starts from a bundle, whose exports it must keep
          preserveEntrySignatures: "strict",
          output: {
            format: output.format,
            strict: true,
            codeSplitting: false
          }
        }
      }
    })
  });
  const [{ output }] = z
    .tuple([z.looseObject({ output: z.tuple([z.looseObject({ code: z.string() })], z.unknown()) })])
    .parse([built].flat());
  const exported = await runBundle({
    code: output[0].code,
    format,
    from: path.join(root, MANIFEST_FILE)
  });
  const { entrypoints } = z.object({ entrypoints: z.array(z.custom<() => Promise<unknown>>()) }).parse(exported);
  return {
    outcomes: await Promise.allSettled(entrypoints.map(withinTimeout)),
    names: modules.map(({ name }) => name),
    // In the order of the outcomes, after the host modules'
    pluginNames: [...hosts.map(() => undefined), ...plugins.map(({ name }) => name)],
    inputs: sourceFiles({
      root,
      ids
    })
  };
}

/** What `load` answers, or a failure once it takes too long, as a top-level `await` that never settles does. */
async function withinTimeout(load: () => Promise<unknown>) {
  const { promise, reject } = Promise.withResolvers<never>();
  const timer = setTimeout(
    () => reject(new Error(`it did not load within ${LOAD_TIMEOUT_MS / MS_PER_SECOND} seconds`)),
    LOAD_TIMEOUT_MS
  );
  try {
    return await Promise.race([load(), promise]);
  } finally {
    clearTimeout(timer);
  }
}

/** `<name>.node.ts` and `<name>.web.ts` are one entrypoint for two hosts, so what both declare alike counts once. */
function oncePerName({ definitions, names }: { definitions: readonly unknown[]; names: readonly string[] }) {
  const unique = new Map(
    definitions.map((definition, index) => [JSON.stringify([names[index], definition]), definition])
  );
  return [...unique.values()];
}

/** The definition of the plugin `name`, with the name. */
function pluginDefinition({ name, definition }: { name: string; definition: unknown }) {
  if (Object(definition).kind !== TYPESCRIPT_PLUGIN_KIND) {
    throw new Error(`${name}.tsplugin.ts needs a default export of defineTypeScriptPlugin`);
  }

  return {
    ...Object(definition),
    name
  };
}

/**
 * What the entrypoints of the extension declare of the manifest, with the files that was read from; or why there is
 * nothing to write, for a module that throws while loading would otherwise lose what it declares.
 */
export async function collectDeclarations(extension: ConfiguredExtension) {
  // Without host entrypoints, what was declared before still has to leave
  const { outcomes, names, pluginNames, inputs } = await loadDefinitions(extension);
  const failed = outcomes.find(outcome => outcome.status === "rejected");
  if (failed !== undefined) {
    return {
      inputs: null,
      declared: undefined,
      skipped: `package.json keeps its declarations: an entrypoint threw while loading (${String(failed.reason)})`
    };
  }

  const definitions = outcomes.flatMap((outcome, index) => {
    if (outcome.status !== "fulfilled") {
      return [];
    }

    const definition: unknown = Object(outcome.value).default;
    const name = pluginNames[index];
    return [
      name === undefined
        ? definition
        : pluginDefinition({
            name,
            definition
          })
    ];
  });
  return {
    inputs,
    declared: declarationsOf({
      root: extension.root,
      definitions: oncePerName({
        definitions,
        names
      })
    }),
    skipped: undefined
  };
}

/**
 * Writes what the entrypoints of the extension declare into its `package.json`. Returns the files that was read from,
 * or why nothing was written.
 */
export async function syncDeclarations(extension: ConfiguredExtension) {
  const { inputs, declared, skipped } = await collectDeclarations(extension);
  if (declared === undefined) {
    return {
      inputs,
      skipped
    };
  }

  writeDeclarations({
    root: extension.root,
    declared
  });
  return {
    inputs,
    skipped
  };
}
