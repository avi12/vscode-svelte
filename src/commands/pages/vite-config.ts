// What `dev` takes from the pages' Vite config. Vite builds the pages with it; the dev server reads no Vite config, so
// all it can honour is `resolve.alias`, and anything else that would shape a served page is an error
import { existsSync } from "node:fs";
import path from "node:path";

import * as z from "zod";

import { pagesConfigFile } from "#shared/config.ts";
import type { ConfiguredExtension } from "#shared/config.ts";
import { importOwnVite } from "#shared/vite/own-vite.ts";

/** The Vite config files, in the order Vite looks for them in a root. */
const CONFIG_NAMES = ["vite.config.ts", "vite.config.js", "vite.config.mts", "vite.config.mjs"];
/** The Svelte plugin, whose work the dev server does itself. */
const SVELTE_PLUGIN = "vite-plugin-svelte";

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

/**
 * The aliases of a pages' Vite config as written.
 *
 * @throws {Error} For an option or a plugin the dev server cannot honour, naming it.
 */
export function aliasesOf({ file, written }: { file: string; written: unknown }) {
  const parsed = configSchema.safeParse(written);
  if (!parsed.success) {
    throw new Error(
      `${file}: dev serves the pages without Vite and honours only resolve.alias (strings) and the Svelte plugin; ` +
        `remove what it cannot:\n${z.prettifyError(parsed.error)}`
    );
  }

  const foreign = pluginNames(parsed.data.plugins).filter(name => !name.startsWith(SVELTE_PLUGIN));
  if (foreign.length > 0) {
    throw new Error(`${file}: dev serves the pages without Vite, which cannot run the plugin ${foreign.join(", ")}`);
  }

  const alias = parsed.data.resolve?.alias ?? {};
  return Array.isArray(alias)
    ? alias.map(({ find, replacement }) => [find, replacement] as const)
    : Object.entries(alias);
}

/** The aliases the pages' own Vite config sets, none without one. */
export async function pageAliases({ root, config, pages }: ConfiguredExtension & { pages: string }) {
  const configured = pagesConfigFile({
    root,
    config
  });
  const file =
    typeof configured === "string"
      ? configured
      : CONFIG_NAMES.map(name => path.join(pages, name)).find(name => existsSync(name));
  if (file === undefined) {
    return [];
  }

  const vite = await importOwnVite(root);
  const loaded = await vite.loadConfigFromFile(
    {
      command: "serve",
      mode: "development"
    },
    file,
    root
  );
  return aliasesOf({
    file,
    written: loaded?.config
  });
}
