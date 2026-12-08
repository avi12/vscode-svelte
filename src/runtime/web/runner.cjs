// @ts-check
// Runs the host modules in a web worker, which has no module loader to hook: each version is a function made from the
// code the bridge sends. The swapper reads it as it reads the Node engine's graph
"use strict";
const { createTimers } = require("../live/handles/timers.cjs");
const { timersPreamble } = require("../native/modules/preambles/timers-preamble.cjs");
const { builtinModule } = require("./builtin-modules.cjs");
const { AWAIT_HOOKS } = require("./protocol.cjs");
const { pauseScopes, resumeScopes } = require("./shims/async-hooks.cjs");

/** The server's mark of a dependency, followed by its file URL. */
const EXTERNAL_PREFIX = "external:";
const VSCODE_SPECIFIER = "vscode";
/** The parameter by which a module reaches its timer functions. */
const TIMERS = "vscodeHotTimers";
/** A module id of the server: an absolute path, with or without a drive. */
const PROJECT_ID = /^(?:[A-Za-z]:)?\//u;

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

/**
 * One version of one module; the swapper reads it as {@link import("../host/module-graph.cjs").HostModule}.
 * @typedef {object} WebModule
 * @property {string} id The server's id of it
 * @property {string} file The file it was read from
 * @property {string} stackName How stack frames name it
 * @property {Set<string>} importers The ids of the modules that import it
 * @property {boolean} isStale Whether an edit replaced it
 * @property {Record<string, unknown>} exports What it exports, filled as it runs
 * @property {Promise<unknown> | undefined} running Its evaluation
 * @property {string} [code] What it runs, which stands for the source a web worker cannot read
 */
/**
 * @typedef {object} WebRunnerParts
 * @property {(id: string) => Promise<string>} fetchModule The code of a module, transformed to a function's body
 * @property {(url: string) => Promise<string>} fetchDependency The CommonJS bundle of a dependency
 * @property {object} api What an import of `vscode` answers
 * @property {string} preamble Runs before each module, on its first line
 * @property {import("../live/handles/registry.cjs").Handles | undefined} [handles] Notes the modules' timers
 * @property {typeof fetch} fetch The `fetch` host modules see, whose requests outlive a swap
 */

/** @param {WebRunnerParts} parts */
function createWebRunner({ fetchModule, fetchDependency, api, preamble, fetch, handles }) {
  /** @type {Map<string, WebModule>} */
  const modules = new Map();
  /** Kept apart from the modules, so a new version knows who imports it. @type {Map<string, Set<string>>} */
  const importers = new Map();
  /** @type {Map<string, Promise<unknown>>} */
  const dependencies = new Map();

  /** The version of each module that ran last. @type {Map<string, WebModule>} */
  const ran = new Map();
  /** Names each version, for what it owns. @type {WeakMap<WebModule, string>} */
  const keys = new WeakMap();
  /** @type {WeakSet<WebModule>} */
  const evaluated = new WeakSet();
  let versionCount = 0;

  /** @param {WebModule} module */
  function timersOf(module) {
    versionCount += 1;
    const key = `${module.id}?${versionCount}`;
    keys.set(module, key);
    return (
      handles &&
      createTimers({
        handles,
        moduleOf: () =>
          evaluated.has(module)
            ? undefined
            : {
                key,
                file: module.file
              }
      })
    );
  }

  /** @param {WebModule | undefined} module */
  function release(module) {
    const key = module && keys.get(module);
    if (key !== undefined) {
      handles?.releaseModule(key);
    }
  }

  /** @param {string} id */
  function importersOf(id) {
    const known = importers.get(id) ?? new Set();
    importers.set(id, known);
    return known;
  }

  /** @param {string} url */
  async function evaluateDependency(url) {
    const code = await fetchDependency(url);
    const made = {
      exports: /** @type {any} */ ({})
    };
    new Function("module", "exports", "require", `${code}\n//# sourceURL=${url}`)(
      made,
      made.exports,
      (/** @type {string} */ name) => {
        if (name === VSCODE_SPECIFIER) {
          return api;
        }

        const builtin = builtinModule(name);
        if (builtin) {
          return builtin;
        }

        throw new Error(`${url} requires ${name}, which a web worker does not have`);
      }
    );
    const { exports } = made;
    // As an ESM import of CommonJS answers: what it exports is also the default
    return "default" in exports
      ? exports
      : {
          ...exports,
          default: exports
        };
  }

  /** @param {string} url */
  function dependency(url) {
    const known = dependencies.get(url) ?? evaluateDependency(url);
    dependencies.set(url, known);
    known.catch(() => dependencies.delete(url));
    return known;
  }

  /**
   * What an import of `specifier` by `importer` answers.
   * @param {{ specifier: string, importer: string, chain: Set<string> }} parts
   */
  function resolve({ specifier, importer, chain }) {
    if (specifier === VSCODE_SPECIFIER) {
      return api;
    }

    if (specifier.startsWith(EXTERNAL_PREFIX)) {
      return dependency(specifier.slice(EXTERNAL_PREFIX.length));
    }

    const builtin = builtinModule(specifier);
    if (builtin) {
      return builtin;
    }

    if (!PROJECT_ID.test(specifier)) {
      throw new Error(
        `${importer} imports ${specifier}, which the web extension host (a web worker) does not have: use ` +
          "`vscode.workspace.fs`, `fetch` or a browser package"
      );
    }

    importersOf(specifier).add(importer);
    return load({
      id: specifier,
      chain
    });
  }

  /** @param {{ module: WebModule, chain: Set<string> }} parts */
  async function evaluate({ module, chain }) {
    const { id, exports } = module;
    const code = await fetchModule(id);
    module.code = code;
    const within = new Set(chain).add(id);
    /** @param {string} specifier */
    function imported(specifier) {
      return Promise.resolve(
        resolve({
          specifier,
          importer: id,
          chain: within
        })
      );
    }
    /** @param {...any} given The name, then what reads it: the transform's positional call */
    function exportName(...[name, read]) {
      Object.defineProperty(exports, name, {
        enumerable: true,
        configurable: true,
        get: read
      });
    }
    /** @param {object} source */
    function exportAll(source) {
      for (const name of Object.keys(source)) {
        if (name !== "default" && !(name in exports)) {
          exportName(name, () => Object(source)[name]);
        }
      }
    }
    const run = new AsyncFunction(
      "__vite_ssr_import__",
      "__vite_ssr_dynamic_import__",
      "__vite_ssr_exportName__",
      "__vite_ssr_exportAll__",
      "__vite_ssr_import_meta__",
      "fetch",
      AWAIT_HOOKS.PAUSE,
      AWAIT_HOOKS.RESUME,
      TIMERS,
      `"use strict";${preamble}${
        handles
          ? timersPreamble({
              code,
              timers: TIMERS
            })
          : ""
      }${code}\n//# sourceURL=${id}`
    );
    await run(
      imported,
      imported,
      exportName,
      exportAll,
      { url: `file:///${id.replace(/^\//u, "")}` },
      fetch,
      pauseScopes,
      resumeScopes,
      timersOf(module)
    );
    evaluated.add(module);
    release(ran.get(id));
    ran.set(id, module);
    return exports;
  }

  /**
   * The current version of a module, evaluated once. A cycle answers what the module has exported so far.
   * @param {{ id: string, chain: Set<string> }} parts
   * @returns {Promise<unknown>}
   */
  function load({ id, chain }) {
    const known = modules.get(id);
    if (known?.running && !known.isStale) {
      return chain.has(id) ? Promise.resolve(known.exports) : known.running;
    }

    /** @type {WebModule} */
    const module = {
      id,
      file: id,
      stackName: id,
      importers: importersOf(id),
      isStale: false,
      exports: Object.create(null),
      running: undefined
    };
    modules.set(id, module);
    module.running = evaluate({
      module,
      chain
    }).catch(error => {
      // So the next try fetches it again
      module.isStale = true;
      release(module);
      throw error;
    });
    return module.running;
  }

  return {
    evaluatedModules: {
      idToModuleMap: modules,
      getModuleById: (/** @type {string} */ id) => modules.get(id),
      invalidateModule(/** @type {{ id: string }} */ { id }) {
        const module = modules.get(id);
        if (module) {
          module.isStale = true;
        }

        // What it imports is asked anew when it runs again
        for (const known of importers.values()) {
          known.delete(id);
        }
      }
    },
    /** @param {string} file */
    import: file =>
      load({
        id: file,
        chain: new Set()
      })
  };
}

module.exports = { createWebRunner };
