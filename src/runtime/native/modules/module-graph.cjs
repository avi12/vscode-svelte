// @ts-check
// The host modules the native engine holds. Node evaluates each version under its own URL, the file's own with a
// query, so `import.meta.url` stays right. Node never forgets a URL: a replaced version stays in memory until the
// extension host ends
"use strict";
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { fetches, fetchPreamble } = require("./preambles/fetch-preamble.cjs");
const { hotPreamble, hotRegistry } = require("./hot-context.cjs");
const { graphHooks } = require("./hooks.cjs");
const { handleRegistry } = require("./tracked/handle-registry.cjs");
const { forgetModules, isMapping, markRun, traceModule } = require("./stack-traces.cjs");
const { timersPreamble } = require("./preambles/timers-preamble.cjs");

/** Marks the URL of a module version; followed by the graph's token and the version's number. */
const VERSION_QUERY = "?vscode-hot=";
/** The URL scheme of the module that stands for `vscode`. */
const API_SCHEME = "vscode-hot-api:";
/** The global by which each graph's module that stands for `vscode` reaches its API. */
const API_REGISTRY = "vscodeHotApis";

/** @typedef {import("../server/protocol.cjs").PushedModule} PushedModule */
/** @typedef {import("../../host/module-graph.cjs").HostModule} HostModule */
/**
 * One version of one module. A stale one is no longer served, but still tells who imports what, as an invalidated
 * module of Vite's does.
 * @typedef {HostModule & { url: string, imports: Import[], isStale: boolean }} Version
 */
/** @typedef {{ id: string, isDynamic: boolean }} Import */

/**
 * @typedef {object} GraphParts
 * @property {(id: string) => Promise<string>} fetchCode Asks the server for a module.
 * @property {(code: string) => string[]} dynamicOf The specifiers a module imports through `import("...")`.
 * @property {(code: string) => string[]} staticOf The specifiers a module imports statically.
 * @property {(id: string) => string} fileOf The path the extension knows a module's file by.
 * @property {unknown} api What an import of `vscode` answers.
 * @property {((file: string) => boolean) | undefined} [isDependency] Whose `import` of `vscode` is answered besides.
 * @property {string} preamble Runs before each module, on its first line, so line numbers stay the server's.
 * @property {typeof globalThis.fetch | undefined} [fetch] What a module's bare `fetch` is; Node's own when none is given.
 * @property {import("../../live/handles/registry.cjs").Handles | undefined} [handles] Notes the modules' timers,
 *   which end with what made them.
 * @property {string} token Tells this graph's URLs from those of every other one in the process.
 * @property {ReturnType<typeof import("./hot-context.cjs").createHotContexts>} [hot] The modules' `import.meta.hot`.
 */

/** The APIs of the graphs in this process, by token. @returns {Map<string, unknown>} */
function apis() {
  const shared = Object(globalThis);
  shared[API_REGISTRY] ??= new Map();
  return shared[API_REGISTRY];
}

/** @param {string} specifier Whether it names a module the server serves, whose id is an absolute path. */
function isProject(specifier) {
  return path.isAbsolute(specifier);
}

/** @param {GraphParts} parts */
function createModuleGraph(parts) {
  const { fetchCode, staticOf, dynamicOf, fileOf, api, fetch: ownFetch, preamble, token, hot, handles } = parts;
  const { isDependency } = parts;
  const ownMark = `${VERSION_QUERY}${token}-`;
  const apiUrl = `${API_SCHEME}${token}`;
  /** @type {Map<string, Version>} */
  const versions = new Map();
  /** @type {Map<string, Set<string>>} */
  const importers = new Map();
  /** The code the server sent along with a command, for modules not made versions yet. @type {Map<string, string>} */
  const supplied = new Map();
  /** @type {Map<string, Promise<Version>>} */
  const requests = new Map();
  /** The code of versions Node has not loaded yet, by URL. @type {Map<string, string>} */
  const unloaded = new Map();
  /** The versions part of an import that succeeded. @type {WeakSet<Version>} */
  const settled = new WeakSet();
  let versionCount = 0;

  apis().set(token, api);
  const tracked = handles
    ? handleRegistry({
        handles,
        token,
        isDependency,
        fetch: ownFetch
      })
    : undefined;
  if (hot) {
    hotRegistry().set(token, hot.contextOf);
  }

  if (ownFetch) {
    fetches().set(token, ownFetch);
  }

  /** @param {string} id */
  function importersOf(id) {
    const known = importers.get(id) ?? new Set();
    importers.set(id, known);
    return known;
  }

  /** @param {string} id */
  function currentVersionOf(id) {
    const version = versions.get(id);
    return version?.isStale ? undefined : version;
  }

  /** @param {{ id: string, code: string }} module */
  function add({ id, code }) {
    for (const { id: imported } of versions.get(id)?.imports ?? []) {
      importers.get(imported)?.delete(id);
    }
    versionCount += 1;
    const [file = id, query] = id.split("?");
    const url = `${pathToFileURL(file).href}${ownMark}${versionCount}${query === undefined ? "" : `&${query}`}`;
    const known = fileOf(file);
    /** @type {Version} */
    const version = {
      id,
      url,
      isStale: false,
      file: known,
      // Mapped frames name the source file; others name the version's URL
      get stackName() {
        return isMapping() ? known : url;
      },
      importers: importersOf(id),
      imports: [
        ...staticOf(code)
          .filter(isProject)
          .map(imported => ({
            id: imported,
            isDynamic: false
          })),
        ...dynamicOf(code)
          .filter(isProject)
          .map(imported => ({
            id: imported,
            isDynamic: true
          }))
      ]
    };
    for (const { id: imported } of version.imports) {
      importersOf(imported).add(id);
    }
    tracked?.added({
      url,
      file: known
    });
    const isHot = hot !== undefined && code.includes("import.meta.hot");
    const lead = [
      preamble,
      ownFetch
        ? fetchPreamble({
            code,
            token
          })
        : "",
      tracked
        ? timersPreamble({
            code,
            timers: tracked.timersOf({
              url,
              file: known
            })
          })
        : "",
      isHot
        ? hotPreamble({
            token,
            id
          })
        : ""
    ].join("");
    const source = lead + code;
    unloaded.set(url, source);
    traceModule({
      versionsOf: `${token}:${id}`,
      url,
      file: known,
      code: source,
      preambleLength: lead.length
    });
    versions.set(id, version);
    return version;
  }

  /** @param {string} id */
  function invalidate(id) {
    const version = versions.get(id);
    if (version) {
      version.isStale = true;
      unloaded.delete(version.url);
    }
  }

  /** @param {string} id */
  async function create(id) {
    const code = supplied.get(id) ?? (await fetchCode(id));
    supplied.delete(id);
    return add({
      id,
      code
    });
  }

  /** @param {string} id */
  async function versionOf(id) {
    const cached = currentVersionOf(id);
    if (cached) {
      return cached;
    }

    const request = requests.get(id) ?? create(id).finally(() => requests.delete(id));
    requests.set(id, request);
    return request;
  }

  /**
   * Fetches whatever of a module and its imports is missing: Node's hooks are synchronous, so all of it comes
   * first. A module behind `import()` that fails to build fails only the import that reaches it.
   * @param {{ id: string, tree: Set<Version>, visited: Set<string> }} parts
   */
  async function fetchTree({ id, tree, visited }) {
    if (visited.has(id)) {
      return;
    }

    visited.add(id);
    const version = await versionOf(id);
    tree.add(version);
    await Promise.all(
      version.imports.map(async imported => {
        const fetching = fetchTree({
          id: imported.id,
          tree,
          visited
        });
        await (imported.isDynamic ? fetching.catch(() => undefined) : fetching);
      })
    );
  }

  const hooks = graphHooks({
    ownMark,
    apiUrl,
    apiExpression: `globalThis.${API_REGISTRY}.get(${JSON.stringify(token)})`,
    api,
    isDependency,
    tracked,
    currentVersionOf,
    unloaded
  });

  return {
    hooks,
    /** The view the swapper and the owner lookup read, shaped like Vite's evaluated modules. */
    evaluatedModules: {
      idToModuleMap: versions,
      getModuleById: (/** @type {string} */ id) => versions.get(id),
      invalidateModule: (/** @type {HostModule} */ module) => invalidate(module.id)
    },
    /**
     * Applies an update whose changes stop at modules that accept them: what changed is disposed, the boundaries are
     * imported again, and the callbacks of those that accept take the new versions. No entrypoint starts anew.
     * @param {{ invalidated: string[], boundaries: { id: string, acceptedBy: string }[] }} update
     */
    async accept({ invalidated, boundaries }) {
      if (!hot) {
        return;
      }

      const accepting = boundaries.map(boundary => ({
        id: boundary.id,
        callbacks: hot.callbacksOf(boundary)
      }));
      for (const id of invalidated) {
        await hot.dispose(id);
        invalidate(id);
      }
      for (const { id, callbacks } of accepting) {
        const updated = await this.load(id);
        for (const callback of callbacks) {
          await callback(updated);
        }
      }
    },
    /** Takes the code of a command, which spares fetching it. @param {PushedModule[]} modules */
    supply(modules) {
      for (const { id, code } of modules) {
        supplied.set(id, code);
      }
    },
    /** Drops the code no import asked for. */
    discardSupplied: () => supplied.clear(),
    /**
     * Imports the current version of a module, fetching what it needs first.
     * @param {string} id
     * @returns {Promise<unknown>}
     */
    async load(id) {
      /** @type {Set<Version>} */
      const tree = new Set();
      try {
        await fetchTree({
          id,
          tree,
          visited: new Set()
        });
        const { url } = await versionOf(id);
        const exported = await import(url);
        for (const version of tree) {
          settled.add(version);
          markRun(version.url);
          tracked?.ran(version);
        }
        return exported;
      } catch (error) {
        // Node remembers that a URL failed, so the next try needs new versions of what never ran
        for (const version of tree) {
          const isCurrent = versions.get(version.id) === version;
          const isNeverRun = isCurrent && !settled.has(version);
          if (isNeverRun) {
            invalidate(version.id);
            tracked?.dropped(version);
          }
        }
        throw error;
      }
    },
    close() {
      apis().delete(token);
      fetches().delete(token);
      hotRegistry().delete(token);
      tracked?.close();
      forgetModules(ownMark);
      versions.clear();
      unloaded.clear();
      supplied.clear();
    }
  };
}

module.exports = { createModuleGraph };
