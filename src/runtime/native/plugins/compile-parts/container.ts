// A plugin container of the host Vite config, with the plugins of Vite's own that it needs

import type * as viteTypes from "vite";
import type { InlineConfig, Plugin, UserConfig } from "vite";

import { lazyGuard } from "#runtime/shared/zod/guard.ts";
/**
 * Vite's plugins that run beside the config's: resolution and TypeScript. The rest of what Vite does, such as
 * `define`, globs and the environment, is the server's.
 */
import { membersOf } from "#runtime/shared/zod/shapes.ts";

/** A list of plugins as an environment holds it, which its type offers only to read. */
export const isPluginList = lazyGuard(z => {
  const shape = z.array(z.looseObject({ name: z.string() }));
  return z.custom<Plugin[]>(value => shape.safeParse(value).success);
});

export const VITE_PLUGINS = [
  "alias",
  "vite:resolve-builtin:get-environment",
  "builtin:vite-resolve",
  "builtin:oxc-runtime",
  "vite:oxc"
];
/** The Svelte plugin, which host modules have no use for. */
const SVELTE_PLUGIN = "vite-plugin-svelte";
/** The environment the plugins run in: the extension host's is a server's, the pages' a browser's. */
export const Environment = {
  HOST: "ssr",
  PAGES: "client"
} as const;

/** The Vite module that the extension installed. */
export type Vite = typeof viteTypes;

/** A plugin container of the config, with Vite's own plugins it needs. */
export async function openContainer({
  vite,
  config,
  names,
  name
}: {
  vite: Vite;
  config: InlineConfig;
  names: ReadonlySet<string>;
  name: string;
}) {
  const resolved = await vite.resolveConfig(config, "serve");
  const environment = new vite.DevEnvironment(name, resolved, { hot: false });
  const plugins: unknown = environment.plugins;
  if (!isPluginList(plugins)) {
    throw new TypeError(`The environment ${name} holds no list of plugins`);
  }

  plugins.splice(0, plugins.length, ...plugins.filter(({ name }) => names.has(name)));
  // Vite runs the start and end hooks for its client environment alone, and this one is the only one here
  for (const plugin of plugins) {
    plugin.perEnvironmentStartEndDuringDev = true;
  }
  await environment.init();
  await environment.pluginContainer.buildStart();
  return Object.assign(environment, { resolved });
}

/** The plugins of `written`, which Vite takes nested to any depth and as promises. */
export async function pluginNames(written: unknown) {
  const plugin = await written;
  if (Array.isArray(plugin)) {
    const nested: string[][] = await Promise.all(plugin.map(pluginNames));
    return nested.flat();
  }

  const name = plugin ? String(membersOf(plugin)["name"]) : "";
  return name && !name.startsWith(SVELTE_PLUGIN) ? [name] : [];
}

/**
 * The config the plugins run under: the one written, with what the server answers itself taken out of Vite's hands.
 */
export function viteConfigOf({ written, isPages, root }: { written: UserConfig; isPages: boolean; root: string }) {
  const config: InlineConfig = {
    ...written,
    // The pages' server scopes the names of a CSS module itself
    ...(isPages
      ? {
          css: {
            ...written.css,
            modules: false as const
          },
          // Nothing is pre-bundled: an import resolves to the file the server serves
          optimizeDeps: {
            noDiscovery: true,
            include: []
          }
        }
      : {}),
    root: written.root ?? root,
    configFile: false as const
  };
  return config;
}
