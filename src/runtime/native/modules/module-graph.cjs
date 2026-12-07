// @ts-check
// The host modules the native engine holds. Node evaluates each version under its own URL, the file's own with a
// query, so `import.meta.url` stays right. Node never forgets a URL: a replaced version stays in memory until the
// extension host ends
"use strict";
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { VSCODE_SPECIFIER } = require("../options.cjs");
const { fetches, fetchPreamble } = require("./fetch-preamble.cjs");
const { hotPreamble, hotRegistry } = require("./hot-context.cjs");
const { forgetModules, isMapping, markRun, traceModule } = require("./stack-traces.cjs");

/** Marks the URL of a module version; followed by the graph's token and the version's number. */
const VERSION_QUERY = "?vscode-hot=";
/** The server's mark of a dependency, followed by its file URL. */
const EXTERNAL_PREFIX = "external:";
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
 * @property {string} preamble Runs before each module, on its first line, so line numbers stay the server's.
 * @property {typeof globalThis.fetch | undefined} [fetch] What a module's bare `fetch` is; Node's own when none is given.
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
function createModuleGraph({ fetchCode, staticOf, dynamicOf, fileOf, api, fetch: ownFetch, preamble, token, hot }) {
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
    const isHot = hot !== undefined && code.includes("import.meta.hot");
    const lead = [
      preamble,
      ownFetch
        ? fetchPreamble({
            code,
            token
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

  /** The source of the module that stands for `vscode`, with an export per property of the API. */
  function apiSource() {
    const names = Object.getOwnPropertyNames(api).filter(name => name !== "default");
    return [
      `const api = globalThis.${API_REGISTRY}.get(${JSON.stringify(token)});`,
      "export default api;",
      ...names.flatMap((name, index) => [
        `const named${index} = api[${JSON.stringify(name)}];`,
        `export { named${index} as ${JSON.stringify(name)} };`
      ])
    ].join("\n");
  }

  /** @type {import("node:module").RegisterHooksOptions} */
  const hooks = {
    // Everything that is not this graph's goes on to the other hooks untouched: the extension host is shared
    resolve(specifier, context, nextResolve) {
      const isOwnParent = context.parentURL?.includes(ownMark) ?? false;
      const isOwnUrl = specifier.includes(ownMark);
      if (isOwnUrl) {
        return {
          url: specifier,
          shortCircuit: true
        };
      }

      if (!isOwnParent) {
        return nextResolve(specifier, context);
      }

      if (specifier === VSCODE_SPECIFIER) {
        return {
          url: apiUrl,
          shortCircuit: true
        };
      }

      if (specifier.startsWith(EXTERNAL_PREFIX)) {
        return {
          url: specifier.slice(EXTERNAL_PREFIX.length),
          shortCircuit: true
        };
      }

      const version = currentVersionOf(specifier);
      if (version) {
        return {
          url: version.url,
          shortCircuit: true
        };
      }

      if (path.isAbsolute(specifier)) {
        throw new Error(`${specifier} could not be built; the log above says why`);
      }

      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url === apiUrl) {
        return {
          format: "module",
          source: apiSource(),
          shortCircuit: true
        };
      }

      if (!url.includes(ownMark)) {
        return nextLoad(url, context);
      }

      const source = unloaded.get(url);
      if (source === undefined) {
        throw new Error(`No code for ${url}`);
      }

      unloaded.delete(url);
      return {
        format: "module",
        source,
        shortCircuit: true
      };
    }
  };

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
        }
        return exported;
      } catch (error) {
        // Node remembers that a URL failed, so the next try needs new versions of what never ran
        for (const version of tree) {
          const isCurrent = versions.get(version.id) === version;
          const isNeverRun = isCurrent && !settled.has(version);
          if (isNeverRun) {
            invalidate(version.id);
          }
        }
        throw error;
      }
    },
    close() {
      apis().delete(token);
      fetches().delete(token);
      hotRegistry().delete(token);
      forgetModules(ownMark);
      versions.clear();
      unloaded.clear();
      supplied.clear();
    }
  };
}

module.exports = { createModuleGraph };
