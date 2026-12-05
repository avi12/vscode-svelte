// What `dev` takes from a Vite config, the pages' or the host modules'. Vite builds with it; the dev servers read no
// Vite config, so this evaluates it and hands them plain data: `resolve.alias` (string forms) and `define`. Anything
// else that would shape what runs, such as a plugin, is an error naming it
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

const pluginSchema = z.looseObject({ name: z.string() });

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

/**
 * The aliases, with absolute paths from `root`, and the defines of a Vite config as written.
 *
 * @throws {Error} For an option or a plugin the dev servers cannot honour, naming it.
 */
export function devSettingsOf({ file, root, written }: { file: string; root: string; written: unknown }) {
  const parsed = configSchema.safeParse(written);
  if (!parsed.success) {
    throw new Error(
      `${file}: dev runs without Vite and honours only resolve.alias (strings), define and the Svelte plugin; ` +
        `remove what it cannot:\n${z.prettifyError(parsed.error)}`
    );
  }

  const foreign = pluginNames(parsed.data.plugins).filter(name => !name.startsWith(SVELTE_PLUGIN));
  if (foreign.length > 0) {
    throw new Error(`${file}: dev runs without Vite, which cannot run the plugin ${foreign.join(", ")}`);
  }

  const alias = parsed.data.resolve?.alias ?? {};
  const found = Array.isArray(alias)
    ? alias.map(({ find, replacement }) => [find, replacement] as const)
    : Object.entries(alias);
  return {
    aliases: found.map(([find, replacement]) => [find, path.resolve(root, replacement)] as const),
    defines: Object.entries(parsed.data.define ?? {}).map(([name, value]) => [name, expressionOf(value)] as const)
  };
}

/** The aliases and defines of the Vite config `file`, evaluated as `dev` serves; none without one. */
export async function loadDevSettings({
  importVite,
  root,
  file
}: {
  importVite: () => Promise<Vite>;
  root: string;
  file: string | false | undefined;
}) {
  if (file === undefined || file === false) {
    return {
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
  return devSettingsOf({
    file,
    root,
    written: loaded?.config
  });
}
