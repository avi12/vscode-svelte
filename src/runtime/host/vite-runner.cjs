// @ts-check
// vscode-svelte's Vite as the host modules' loader: its server, its module runner, and the edits it reports
"use strict";
const { builtinModules } = require("node:module");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { rootAliases } = require("./root-alias.cjs");
const { createViteLogger } = require("./vite-logger.cjs");

/** The editor API's specifier: VS Code answers it per extension, so it never resolves on disk. */
const VSCODE_SPECIFIER = "vscode";
/** Vite's server-side environment, where the host modules run. */
const HOST_ENVIRONMENT = "ssr";
/** `tsconfig.json` and the ones it extends, named after it. */
const TYPESCRIPT_CONFIG = /^tsconfig(\..+)?\.json$/;
/**
 * Left to the runtime instead of resolved by Vite. Replaces Vite's default list, so Node's builtins are named
 * again; without `vscode`, Vite looks for it on disk and fails with "Cannot find module".
 */
const HOST_BUILTINS = [...builtinModules, /^node:/, VSCODE_SPECIFIER];

/** @typedef {import("./log.cjs").Log} Log */

/**
 * What the installer writes into the extension's entry.
 * @typedef {object} LoaderOptions
 * @property {string} root The extension folder.
 * @property {string} viteFolder vscode-svelte's folder, whose Vite runs the host modules.
 * @property {string} entrypointsFolder The entrypoints folder, relative to the extension folder.
 * @property {string} pageEntry A webview page's entry file in its entrypoint folder.
 * @property {string | false} configFile The Vite config for host modules (aliases, plugins), or `false` for none.
 * @property {boolean} rootAlias Whether `@/` imports resolve from the extension folder.
 * @property {string} swapMessage Passed on to the live API.
 * @property {string} reloadMarker Passed on to the live API.
 * @property {string} originGlobal The name the host modules read `origin` by.
 * @property {string} origin Where the webviews are served.
 */

/**
 * Starts vscode-svelte's Vite without an HTTP server, and a module runner on its server-side environment.
 * @param {object} parts
 * @param {LoaderOptions} parts.options
 * @param {unknown} parts.api What host modules get for `import ... from "vscode"`.
 * @param {Log} parts.log
 * @param {(ids: string[]) => void} parts.onEdited Called with the module ids an edit touched.
 * @param {() => void} parts.onReconfigured Called when this runner's configuration is out of date.
 */
async function createHostRunner({ options, api, log, onEdited, onReconfigured }) {
  /** @type {typeof import("vite")} */
  const vite = await importFromFolder({
    specifier: "vite",
    folder: options.viteFolder
  });
  /** @type {typeof import("vite/module-runner")} */
  const runnerModule = await importFromFolder({
    specifier: "vite/module-runner",
    folder: options.viteFolder
  });
  const server = await vite.createServer(
    createServerConfig({
      options,
      log,
      onEdited
    })
  );
  watchEntrypoints({
    server,
    folder: path.resolve(options.root, options.entrypointsFolder),
    onEdited
  });
  // A changed config or env file restarts Vite's server, which would leave the runner on a closed one: the loader
  // starts a new server and runner instead
  server.restart = async () => onReconfigured();
  watchTypeScriptConfig({
    server,
    onReconfigured
  });
  const environment = server.environments[HOST_ENVIRONMENT];
  if (!environment) {
    await server.close();
    throw new Error(`Vite has no "${HOST_ENVIRONMENT}" environment to run the host modules in`);
  }

  const runner = vite.createServerModuleRunner(environment, {
    // Edits arrive through the swap plugin instead, which re-evaluates only what changed
    hmr: false,
    // The extension host is shared with other extensions: no global Error.prepareStackTrace patch
    sourcemapInterceptor: false,
    evaluator: createEvaluator({
      evaluator: new runnerModule.ESModulesEvaluator(),
      api
    })
  });
  return {
    server,
    runner
  };
}

/**
 * A new or deleted file may add or remove an entrypoint without touching any evaluated module.
 * @param {{ server: import("vite").ViteDevServer, folder: string, onEdited: (ids: string[]) => void }} parts
 */
function watchEntrypoints({ server, folder, onEdited }) {
  /** @param {string} file */
  function onChange(file) {
    if (path.resolve(file).startsWith(`${folder}${path.sep}`)) {
      onEdited([]);
    }
  }
  server.watcher.on("add", onChange);
  server.watcher.on("unlink", onChange);
}

/**
 * The `paths` of a `tsconfig.json` shape how imports resolve.
 * @param {{ server: import("vite").ViteDevServer, onReconfigured: () => void }} parts
 */
function watchTypeScriptConfig({ server, onReconfigured }) {
  server.watcher.on("change", file => {
    // A tool writes its own into a dot folder on every run, such as svelte-check's, which shapes no import
    const isGenerated = path
      .dirname(file)
      .split(path.sep)
      .some(part => part.startsWith("."));
    const isOwnConfig = !isGenerated && TYPESCRIPT_CONFIG.test(path.basename(file));
    if (isOwnConfig) {
      onReconfigured();
    }
  });
}

/**
 * @param {{ options: LoaderOptions, log: Log, onEdited: (ids: string[]) => void }} parts
 * @returns {import("vite").InlineConfig}
 */
function createServerConfig({ options, log, onEdited }) {
  return {
    root: options.root,
    configFile: options.configFile,
    appType: "custom",
    // No HTTP server and no browser socket: the extension host asks for modules in process
    server: {
      middlewareMode: true,
      ws: false,
      // Vite answers a changed tsconfig.json with a full reload, even one a tool generates on every run
      watch: {
        ignored: ["**/.svelte-check/**"]
      }
    },
    // The crawl looks for browser dependencies, and no host module runs in a browser
    optimizeDeps: {
      noDiscovery: true
    },
    // `@/` and the aliases from tsconfig `paths` resolve as in the release build, which sets the same
    resolve: {
      alias: rootAliases({
        root: options.root,
        isEnabled: options.rootAlias
      }),
      tsconfigPaths: true
    },
    environments: {
      [HOST_ENVIRONMENT]: {
        resolve: {
          builtins: HOST_BUILTINS
        }
      }
    },
    // Where the webviews are served, written into the host modules in place of the name they read it by. A global
    // would be one for every extension in the host, and each has its own pages server
    define: {
      [options.originGlobal]: JSON.stringify(options.origin)
    },
    customLogger: createViteLogger(log),
    plugins: [createSwapPlugin(onEdited)]
  };
}

/**
 * Reports which host modules an edit touched, and keeps Vite from handling it: its default would have the
 * runner drop every evaluated module.
 * @param {(ids: string[]) => void} onEdited
 * @returns {import("vite").Plugin}
 */
function createSwapPlugin(onEdited) {
  return {
    name: "vscode-svelte:swap",
    // Last, so it sees the modules other plugins narrowed an edit down to
    enforce: "post",
    hotUpdate({ modules }) {
      if (this.environment.name !== HOST_ENVIRONMENT) {
        return undefined;
      }

      // The server's ids are the runner's ids; a file no host module imported has none
      const ids = modules.flatMap(module => module.id ?? []);
      if (ids.length > 0) {
        onEdited(ids);
      }

      return [];
    }
  };
}

/**
 * Vite's own evaluator, except that `vscode` is the live API instead of a module on disk.
 * @param {{ evaluator: import("vite/module-runner").ESModulesEvaluator, api: unknown }} parts
 * @returns {import("vite/module-runner").ModuleEvaluator}
 */
function createEvaluator({ evaluator, api }) {
  return {
    // The line count of the wrapper Vite evaluates modules in, for its source maps
    startOffset: evaluator.startOffset,
    // The source URL names the module in stacks, which tell what entrypoint a late registration serves
    runInlinedModule: (runnerContext, code, module) =>
      evaluator.runInlinedModule(runnerContext, `${code}\n//# sourceURL=${module.file}`),
    runExternalModule: file => (file === VSCODE_SPECIFIER ? Promise.resolve(api) : evaluator.runExternalModule(file))
  };
}

/**
 * Imports a package from the extension's folder, so the loader runs the extension's own copy.
 * @param {{ specifier: string, folder: string }} parts
 */
function importFromFolder({ specifier, folder }) {
  const file = require.resolve(specifier, { paths: [folder] });
  return import(pathToFileURL(file).href);
}

module.exports = {
  createHostRunner,
  VSCODE_SPECIFIER
};
