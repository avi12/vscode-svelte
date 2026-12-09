// @ts-check
// A plugin container of the host Vite config, with the plugins of Vite's own that it needs
"use strict";

/**
 * Vite's plugins that run beside the config's: resolution and TypeScript. The rest of what Vite does, such as
 * `define`, globs and the environment, is the server's.
 */
const VITE_PLUGINS = [
  "alias",
  "vite:resolve-builtin:get-environment",
  "builtin:vite-resolve",
  "builtin:oxc-runtime",
  "vite:oxc"
];
/** The Svelte plugin, which host modules have no use for. */
const SVELTE_PLUGIN = "vite-plugin-svelte";
/** The environment the plugins run in: the extension host's is a server's, the pages' a browser's. */
const Environment = /** @type {const} */ ({
  HOST: "ssr",
  PAGES: "client"
});

/** @typedef {typeof import("vite")} Vite */

/**
 * A plugin container of the config, with Vite's own plugins it needs.
 * @param {{ vite: Vite, config: import("vite").InlineConfig, names: ReadonlySet<string>, name: string }} parts
 */
async function openContainer({ vite, config, names, name }) {
  const resolved = await vite.resolveConfig(config, "serve");
  const environment = new vite.DevEnvironment(name, resolved, { hot: false });
  const plugins = /** @type {import("vite").Plugin[]} */ (environment.plugins);
  plugins.splice(0, plugins.length, ...plugins.filter(({ name }) => names.has(name)));
  // Vite runs the start and end hooks for its client environment alone, and this one is the only one here
  for (const plugin of plugins) {
    plugin.perEnvironmentStartEndDuringDev = true;
  }
  await environment.init();
  await environment.pluginContainer.buildStart();
  return Object.assign(environment, { resolved });
}

/**
 * The plugins of `written`, which Vite takes nested to any depth and as promises.
 * @param {unknown} written
 * @returns {Promise<string[]>}
 */
async function pluginNames(written) {
  const plugin = await written;
  if (Array.isArray(plugin)) {
    return (await Promise.all(plugin.map(pluginNames))).flat();
  }

  const name = plugin ? String(Object(plugin).name) : "";
  return name && !name.startsWith(SVELTE_PLUGIN) ? [name] : [];
}

/**
 * The config the plugins run under: the one written, with what the server answers itself taken out of Vite's hands.
 * @param {{ written: import("vite").UserConfig, isPages: boolean, root: string }} parts
 * @returns {import("vite").InlineConfig}
 */
function viteConfigOf({ written, isPages, root }) {
  return {
    ...written,
    // The pages' server scopes the names of a CSS module itself
    ...(isPages
      ? {
          css: {
            ...written.css,
            modules: /** @type {const} */ (false)
          },
          // Nothing is pre-bundled: an import resolves to the file the server serves
          optimizeDeps: {
            noDiscovery: true,
            include: []
          }
        }
      : {}),
    root: written.root ?? root,
    configFile: /** @type {const} */ (false)
  };
}

module.exports = {
  Environment,
  openContainer,
  pluginNames,
  viteConfigOf,
  VITE_PLUGINS
};
