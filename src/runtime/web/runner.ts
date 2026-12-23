// Runs the host modules in a web worker, which has no module loader to hook: each version is a function made from the
// code the bridge sends. The swapper reads it as it reads the Node engine's graph

import type { Handles } from "#runtime/live/handles/registry.ts";
import { createTimers } from "#runtime/live/handles/timers.ts";
import { timersPreamble } from "#runtime/native/modules/preambles/timers-preamble.ts";
import { membersOf } from "#runtime/shared/zod/shapes.ts";

import { builtinModule } from "./builtin-modules.ts";
import { AWAIT_HOOKS } from "./protocol.ts";
import { pauseScopes, resumeScopes } from "./shims/suspensions.ts";

/** The server's mark of a dependency, followed by its file URL. */
const EXTERNAL_PREFIX = "external:";
const VSCODE_SPECIFIER = "vscode";
/** The parameter by which a module reaches its timer functions. */
const TIMERS = "vscodeHotTimers";
/** A module id of the server: an absolute path, with or without a drive. */
const PROJECT_ID = /^(?:[A-Za-z]:)?\//u;

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

/** One version of one module; the swapper reads it as {@link import("../host/module-graph.ts").HostModule}. */
interface WebModule {
  /** The server's id of it */
  id: string;
  /** The file it was read from */
  file: string;
  /** How stack frames name it */
  stackName: string;
  /** The ids of the modules that import it */
  importers: Set<string>;
  /** Whether an edit replaced it */
  isStale: boolean;
  /** What it exports, filled as it runs */
  exports: Record<string, unknown>;
  /** Its evaluation */
  running: Promise<unknown> | undefined;
  /** What it runs, which stands for the source a web worker cannot read */
  code?: string;
}
interface WebRunnerParts {
  /** The code of a module, transformed to a function's body */
  fetchModule: (id: string) => Promise<string>;
  /** The CommonJS bundle of a dependency */
  fetchDependency: (url: string) => Promise<string>;
  /** What an import of `vscode` answers */
  api: object;
  /** Runs before each module, on its first line */
  preamble: string;
  /** Notes the modules' timers */
  handles?: Handles | undefined;
  /** The `fetch` host modules see, whose requests outlive a swap */
  fetch: typeof fetch;
}

/** Runs the extension's modules in the web worker and swaps the ones that changed. */
export function createWebRunner({ fetchModule, fetchDependency, api, preamble, fetch, handles }: WebRunnerParts) {
  const modules: Map<string, WebModule> = new Map();
  /** Kept apart from the modules, so a new version knows who imports it. */
  const importers: Map<string, Set<string>> = new Map();

  const dependencies: Map<string, Promise<unknown>> = new Map();

  /** The version of each module that ran last. */
  const ran: Map<string, WebModule> = new Map();
  /** Names each version, for what it owns. */
  const keys: WeakMap<WebModule, string> = new WeakMap();

  const evaluated: WeakSet<WebModule> = new WeakSet();
  let versionCount = 0;
  handles?.addExportSource(() => [...modules].map(([id, module]) => [id, module.exports]));

  function timersOf(module: WebModule) {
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

  function release(module: WebModule | undefined) {
    const key = module && keys.get(module);
    if (key !== undefined) {
      handles?.releaseModule(key);
    }
  }

  function importersOf(id: string) {
    const known = importers.get(id) ?? new Set();
    importers.set(id, known);
    return known;
  }

  async function evaluateDependency(url: string) {
    const code = await fetchDependency(url);
    const made: { exports: Record<string, unknown> } = {
      exports: {}
    };
    new Function("module", "exports", "require", `${code}\n//# sourceURL=${url}`)(
      made,
      made.exports,
      (name: string) => {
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

  function dependency(url: string) {
    const known = dependencies.get(url) ?? evaluateDependency(url);
    dependencies.set(url, known);
    known.catch(() => dependencies.delete(url));
    return known;
  }

  /** What an import of `specifier` by `importer` answers. */
  function resolve({ specifier, importer, chain }: { specifier: string; importer: string; chain: Set<string> }) {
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

  async function evaluate({ module, chain }: { module: WebModule; chain: Set<string> }) {
    const { id, exports } = module;
    const code = await fetchModule(id);
    module.code = code;
    const within = new Set(chain).add(id);

    function imported(specifier: string) {
      return Promise.resolve(
        resolve({
          specifier,
          importer: id,
          chain: within
        })
      );
    }
    /** Defines a getter on the module's exports. */
    function exportName(...[name, read]: [name: string, read: () => unknown]) {
      Object.defineProperty(exports, name, {
        enumerable: true,
        configurable: true,
        get: read
      });
    }

    function exportAll(source: object) {
      for (const name of Object.keys(source)) {
        if (name !== "default" && !(name in exports)) {
          exportName(name, () => membersOf(source)[name]);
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

  /** The current version of a module, evaluated once. A cycle answers what the module has exported so far. */
  function load({ id, chain }: { id: string; chain: Set<string> }) {
    const known = modules.get(id);
    if (known?.running && !known.isStale) {
      return chain.has(id) ? Promise.resolve(known.exports) : known.running;
    }

    const module: WebModule = {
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
      getModuleById: (id: string) => modules.get(id),
      invalidateModule({ id }: { id: string }) {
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
    import: (file: string) =>
      load({
        id: file,
        chain: new Set()
      })
  };
}
