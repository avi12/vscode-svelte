// What `dev` takes from a Vite config, the pages' or the host modules'. Vite builds with it; the dev servers read no
// Vite config, so this evaluates it and hands them plain data: `resolve.alias` (string forms) and `define`. Its plugins
// run beside the server, in the host's sidecar or the pages' transform; anything else that would shape what runs is an
// error naming it
import path from "node:path";

import * as z from "zod";

import type { Vite } from "#shared/vite/own-vite.ts";

/** The Svelte plugin, whose work the pages' server does itself. */
const SVELTE_PLUGIN = "vite-plugin-svelte";
/** What `define` turns a value into when it is no expression already, as Vite does for one that is no string. */
const UNDEFINED = "undefined";

const aliasSchema = z.union([
  z.record(z.string(), z.string()),
  z.array(
    z.strictObject({
      find: z.string(),
      replacement: z.string()
    })
  )
]);

const configSchema = z.strictObject({
  plugins: z.unknown().optional(),
  // Read by `build` alone
  build: z.unknown().optional(),
  define: z.record(z.string(), z.unknown()).optional(),
  resolve: z
    .strictObject({
      alias: aliasSchema.optional(),
      // Bare imports resolve from the extension folder, so there is one copy of each; `paths` are always honoured
      dedupe: z.unknown().optional(),
      tsconfigPaths: z.boolean().optional()
    })
    .optional()
});

/** What the pages' transform runs the config with besides: stylesheets, assets and workers. */
const pagesSchema = configSchema.extend({
  css: z.unknown().optional(),
  assetsInclude: z.unknown().optional(),
  worker: z.unknown().optional(),
  // No dependency is pre-bundled ahead of a page
  optimizeDeps: z.unknown().optional()
});

const pluginSchema = z.looseObject({ name: z.string() });

/** The options an issue of the config is about, as dotted paths. */
function optionsOf(issue: z.core.$ZodIssue) {
  const written = issue.path.map(String);
  if (issue.code !== "unrecognized_keys") {
    return [written.join(".")];
  }

  return issue.keys.map(key => [...written, key].join("."));
}

/** The names of the plugins, which Vite takes nested to any depth. */
function pluginNames(plugins: unknown) {
  return [plugins].flat(Number.POSITIVE_INFINITY).flatMap(written => {
    const plugin = pluginSchema.safeParse(written);
    return plugin.success ? [plugin.data.name] : [];
  });
}

/** A define's value as the expression Vite puts in its place: a string is one already. */
function expressionOf(value: unknown) {
  return typeof value === "string" ? value : (JSON.stringify(value) ?? UNDEFINED);
}

/** A Vite config as written, of the pages with `isPages`. */
interface Written {
  file: string;
  root: string;
  written: unknown;
  isPages?: boolean;
}

/**
 * The aliases, with absolute paths from `root`, and the defines of a Vite config as written, and whether it has plugins
 * to run.
 *
 * @throws {Error} For an option the dev servers cannot honour, naming it.
 */
export function devSettingsOf({ file, root, written, isPages = false }: Written) {
  const parsed = (isPages ? pagesSchema : configSchema).safeParse(written);
  if (!parsed.success) {
    const refused = parsed.error.issues.flatMap(optionsOf).join(", ");
    throw new Error(
      `${file}: dev runs without Vite and cannot honour ${refused}; it takes resolve.alias (strings) and define`
    );
  }

  const foreign = pluginNames(parsed.data.plugins).filter(name => !name.startsWith(SVELTE_PLUGIN));
  const hasPlugins = foreign.length > 0;

  const alias = parsed.data.resolve?.alias ?? {};
  const found = Array.isArray(alias)
    ? alias.map(({ find, replacement }) => [find, replacement] as const)
    : Object.entries(alias);
  return {
    hasPlugins,
    aliases: found.map(([find, replacement]) => [find, path.resolve(root, replacement)] as const),
    defines: Object.entries(parsed.data.define ?? {}).map(([name, value]) => [name, expressionOf(value)] as const)
  };
}

/** The aliases and defines of the Vite config `file`, evaluated as `dev` serves; none without one. */
export async function loadDevSettings({
  importVite,
  root,
  file,
  isPages = false
}: {
  importVite: () => Promise<Vite>;
  root: string;
  file: string | false | undefined;
  isPages?: boolean;
}) {
  if (file === undefined || file === false) {
    return {
      hasPlugins: false,
      aliases: [],
      defines: []
    };
  }

  const vite = await importVite();
  const loaded = await vite.loadConfigFromFile(
    {
      command: "serve",
      mode: "development"
    },
    file,
    root
  );
  const settings = devSettingsOf({
    file,
    root,
    written: loaded?.config,
    isPages
  });
  if (!settings.hasPlugins) {
    return settings;
  }

  // What the plugins' `config` adds, which only a resolved config holds
  const { define = {}, resolve } = await vite.resolveConfig(
    {
      configFile: file,
      root,
      logLevel: "silent"
    },
    "serve"
  );
  return {
    ...settings,
    ...settingsWithPlugins({
      settings,
      define,
      alias: resolve.alias
    })
  };
}

/**
 * `settings` with the aliases and defines of a resolved config; of its aliases only those to an absolute path count,
 * which leaves out Vite's own.
 */
export function settingsWithPlugins({
  settings,
  define,
  alias
}: {
  settings: Pick<ReturnType<typeof devSettingsOf>, "aliases" | "defines">;
  define: Record<string, unknown>;
  alias: readonly {
    find: string | RegExp;
    replacement: string;
  }[];
}) {
  const added = alias.flatMap(({ find, replacement }) => {
    const isFromAPlugin = typeof find === "string" && path.isAbsolute(replacement);
    return isFromAPlugin ? [[find, path.normalize(replacement)] as const] : [];
  });
  return {
    aliases: [...new Map([...settings.aliases, ...added])],
    defines: [
      ...new Map([
        ...settings.defines,
        ...Object.entries(define).map(([name, value]) => [name, expressionOf(value)] as const)
      ])
    ]
  };
}
