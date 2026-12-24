// The host modules the native engine holds. By default each version runs as a function over code the server wrote in
// the function format, so a replaced version is collected. With `VSCODE_SVELTE_MODULE_FORMAT=native` Node evaluates
// each under its own URL, the file's own with a query, so `import.meta.url` stays right; Node never forgets a URL, so
// a replaced version stays in memory until the extension host ends

import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

import type { HostModule } from "#runtime/host/module-graph.ts";
import type { Handles } from "#runtime/live/handles/registry.ts";
import { installPolyfills, largeGlobalsPreamble } from "#runtime/native/polyfills/polyfills.ts";
import type { PushedModule } from "#runtime/native/server/protocol.ts";

import {
  FUNCTION_EPILOGUE,
  FUNCTION_PROLOGUE,
  functionEvaluator,
  ModuleFormat
} from "./evaluator/function-evaluator.ts";
import { API_REGISTRY, apis, graphHooks } from "./hooks.ts";
import { hotPreamble, hotRegistry } from "./hot-context.ts";
import type { createHotContexts } from "./hot-context.ts";
import { fetches, fetchPreamble } from "./preambles/fetch-preamble.ts";
import { timersPreamble } from "./preambles/timers-preamble.ts";
import { forgetModules, isMapping, markRun, traceModule } from "./stack-traces.ts";
import { handleRegistry } from "./tracked/handle-registry.ts";

/** Marks the URL of a module version; followed by the graph's token and the version's number. */
const VERSION_QUERY = "?vscode-hot=";
/** Marks the URL of the module that resolves packages for a version. */
const RESOLVER_QUERY = "resolver";
/** The URL scheme of the module that stands for `vscode`. */
const API_SCHEME = "vscode-hot-api:";

/**
 * One version of one module. A stale one is no longer served, but still tells who imports what, as an invalidated
 * module of Vite's does.
 */
type Version = HostModule & {
  url: string;
  imports: Import[];
  isStale: boolean;
};
interface Import {
  id: string;
  isDynamic: boolean;
}

interface GraphParts {
  /** Asks the server for a module. */
  fetchCode: (id: string) => Promise<string>;
  /** The specifiers a module imports through `import("...")`. */
  dynamicOf: (code: string) => string[];
  /** The specifiers a module imports statically. */
  staticOf: (code: string) => string[];
  /** The path the extension knows a module's file by. */
  fileOf: (id: string) => string;
  /** What an import of `vscode` answers. */
  api: unknown;
  /** Whose `import` of `vscode` is answered besides. */
  isDependency?: ((file: string) => boolean) | undefined;
  /** Runs before each module, on its first line, so line numbers stay the server's. */
  preamble: string;
  /** What a module's bare `fetch` is; Node's own when none is given. */
  fetch?: typeof globalThis.fetch | undefined;
  /**
   * Notes the modules' timers,
   * which end with what made them.
   */
  handles?: Handles | undefined;
  /** Told of a file a project module reads with `fs`, with the module's file. */
  onRead?: ((read: { module: string; file: string }) => void) | undefined;
  /** Told what a new version of a class did to the live instances of the one before it. */
  onMigrated?: ((report: { id: string; name: string; migrated: number; kept: number }) => void) | undefined;
  /** Tells this graph's URLs from those of every other one in the process. */
  token: string;
  /** The modules' `import.meta.hot`. */
  hot?: ReturnType<typeof createHotContexts>;
  /** Told of each version Node loads, which it keeps for good. */
  onLoaded?: ((source: string) => void) | undefined;
  /** How versions are evaluated; native modules when none is given. */
  format?: ModuleFormat | undefined;
}

/** Whether a specifier names a file of the project rather than a package or a builtin. */
function isProject(specifier: string) {
  return path.isAbsolute(specifier);
}

/** The graph of the loaded project modules, which swaps the ones that changed. */
export function createModuleGraph(parts: GraphParts) {
  const {
    fetchCode,
    staticOf,
    dynamicOf,
    fileOf,
    api,
    fetch: ownFetch,
    preamble,
    token,
    hot,
    handles,
    onRead,
    onMigrated
  } = parts;
  const { isDependency } = parts;
  const ownMark = `${VERSION_QUERY}${token}-`;
  const apiUrl = `${API_SCHEME}${token}`;

  const isFunction = parts.format === ModuleFormat.FUNCTION;
  const versions: Map<string, Version> = new Map();

  const importers: Map<string, Set<string>> = new Map();
  /** The code the server sent along with a command, for modules not made versions yet. */
  const supplied: Map<string, string> = new Map();

  const requests: Map<string, Promise<Version>> = new Map();
  /** The code of versions Node has not loaded yet, by URL. */
  const unloaded: Map<string, string> = new Map();
  /** The versions part of an import that succeeded. */
  const settled: WeakSet<Version> = new WeakSet();
  /** The versions that each load in progress fetched. */
  const loads: Set<Set<Version>> = new Set();
  /** The modules that an entrypoint whose latest code failed still runs an older version of. */
  let held: ReadonlySet<string> = new Set();
  let versionCount = 0;
  /** Whether a swap is under way, so what older versions made may still be at work. */
  let isSwapping = false;

  installPolyfills();
  apis().set(token, api);
  /** Lets a timer find out which export its callback is. */
  const removeExportSource = handles?.addExportSource(() =>
    [...versions].map(([id, version]) => [id, version.exports])
  );
  const tracked = handles
    ? handleRegistry({
        handles,
        token,
        isDependency,
        fetch: ownFetch,
        onRead
      })
    : undefined;
  if (hot) {
    hotRegistry().set(token, hot.contextOf);
  }

  if (ownFetch) {
    fetches().set(token, ownFetch);
  }

  function importersOf(id: string) {
    const known = importers.get(id) ?? new Set();
    importers.set(id, known);
    return known;
  }

  function currentVersionOf(id: string) {
    const version = versions.get(id);
    return version?.isStale ? undefined : version;
  }

  function add({ id, code }: { id: string; code: string }) {
    for (const { id: imported } of versions.get(id)?.imports ?? []) {
      importers.get(imported)?.delete(id);
    }
    versionCount += 1;
    const [file = id, query] = id.split("?");
    const url = `${pathToFileURL(file).href}${ownMark}${versionCount}${query === undefined ? "" : `&${query}`}`;
    const known = fileOf(file);

    const version: Version = {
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
    // A function-format module reaches `import.meta.hot` through the evaluator, which hands it its meta
    const isHot = hot !== undefined && !isFunction && code.includes("import.meta.hot");
    const lead = [
      preamble,
      largeGlobalsPreamble(code),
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
    const source = isFunction ? FUNCTION_PROLOGUE + lead + code + FUNCTION_EPILOGUE : lead + code;
    unloaded.set(url, source);
    traceModule({
      versionsOf: `${token}:${id}`,
      url,
      file: known,
      code,
      preambleLength: isFunction ? FUNCTION_PROLOGUE.length + lead.length : lead.length
    });
    versions.set(id, version);
    return version;
  }

  function invalidate(id: string) {
    const version = versions.get(id);
    if (version) {
      version.isStale = true;
      unloaded.delete(version.url);
    }
  }

  async function create(id: string) {
    const code = supplied.get(id) ?? (await fetchCode(id));
    supplied.delete(id);
    return add({
      id,
      code
    });
  }

  async function versionOf(id: string) {
    const cached = currentVersionOf(id);
    if (cached) {
      return cached;
    }

    const request = requests.get(id) ?? create(id).finally(() => requests.delete(id));
    requests.set(id, request);
    return request;
  }

  const evaluator = isFunction
    ? functionEvaluator({
        isProject,
        versionOf,
        takeSource(url) {
          const source = unloaded.get(url);
          unloaded.delete(url);
          return source;
        },
        hotOf: id => hot?.contextOf(id),
        loadDynamic,
        resolvePackage,
        onMigrated,
        onExports({ id, exports }) {
          const version = versions.get(id);
          if (version) {
            version.exports = exports;
          }
        }
      })
    : undefined;

  /**
   * Asks Node's own `import.meta.resolve` for a package, by a module that stands at the URL of the version that asks:
   * the exports of a package that `import` gets are not those that `require` does.
   */
  function resolvePackage({ specifier, parent }: { specifier: string; parent: string }) {
    const asker = `${parent}&${RESOLVER_QUERY}`;
    // Node loads it once, and asks for its code no more
    unloaded.set(asker, "export const resolve = import.meta.resolve;");
    const { resolve }: Pick<ImportMeta, "resolve"> = createRequire(parent)(asker);
    unloaded.delete(asker);
    return resolve(specifier);
  }

  /** Imports what an `import()` reaches, and notes who asked: the code of the importer may not name it. */
  async function loadDynamic({ importer, id }: { importer: string; id: string }) {
    const version = versions.get(importer);
    const isNoted = version === undefined || version.imports.some(imported => imported.id === id);
    if (!isNoted) {
      version.imports.push({
        id,
        isDynamic: true
      });
      importersOf(id).add(importer);
    }

    const exported = await load(id);
    // No swap comes to settle what a request runs for the first time after an edit
    if (!isSwapping) {
      evaluator?.settle(held);
    }

    return exported;
  }

  /** Ends a swap: calls and live instances reach the newest versions, but for those of the modules held back. */
  function settle() {
    isSwapping = false;
    evaluator?.settle(held);
  }

  /**
   * Fetches whatever of a module and its imports is missing: Node's hooks are synchronous, so all of it comes
   * first. A module behind `import()` that fails to build fails only the import that reaches it.
   */
  async function fetchTree({ id, tree, visited }: { id: string; tree: Set<Version>; visited: Set<string> }) {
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

  /** Imports the current version of a module, fetching what it needs first. */
  async function load(id: string) {
    const tree: Set<Version> = new Set();
    loads.add(tree);
    try {
      await fetchTree({
        id,
        tree,
        visited: new Set()
      });
      const { url } = await versionOf(id);
      const exported = evaluator ? await evaluator.importModule(id) : await import(url);
      // What is behind an `import()` came along, and runs with the load of its own that asks for it
      for (const version of [...tree].filter(fetched => evaluator?.hasRun(fetched) ?? true)) {
        settled.add(version);
        markRun(version.url);
        tracked?.ran(version);
        evaluator?.loaded({
          version,
          isApplied: true
        });
      }
      return exported;
    } catch (error) {
      // Node remembers that a URL failed, so the next try needs new versions of what never ran
      for (const version of tree) {
        const isCurrent = versions.get(version.id) === version;
        const isNeverRun = isCurrent && !settled.has(version);
        // One that another load fetched too may be running yet, and that load tells how it went
        const isShared = [...loads].some(other => other !== tree && other.has(version));
        if (isNeverRun && !isShared) {
          invalidate(version.id);
          tracked?.dropped(version);
          evaluator?.loaded({
            version,
            isApplied: false
          });
        }
      }
      throw error;
    } finally {
      loads.delete(tree);
    }
  }

  const hooks = graphHooks({
    ownMark,
    apiUrl,
    apiExpression: `globalThis.${API_REGISTRY}.get(${JSON.stringify(token)})`,
    api,
    isDependency,
    tracked,
    currentVersionOf,
    unloaded,
    onLoaded: parts.onLoaded
  });

  return {
    hooks,
    /** A swap is over, but for the modules that are held back. */
    settle(outcome: { held: ReadonlySet<string> }) {
      ({ held } = outcome);
      settle();
    },
    /** The view the swapper and the owner lookup read, shaped like Vite's evaluated modules. */
    evaluatedModules: {
      idToModuleMap: versions,
      getModuleById: (id: string) => versions.get(id),
      invalidateModule(module: HostModule) {
        isSwapping = true;
        invalidate(module.id);
      }
    },
    /**
     * Applies an update whose changes stop at modules that accept them: what changed is disposed, the boundaries are
     * imported again, and the callbacks of those that accept take the new versions. No entrypoint starts anew.
     */
    async accept({
      invalidated,
      boundaries
    }: {
      invalidated: string[];
      boundaries: {
        id: string;
        acceptedBy: string;
      }[];
    }) {
      if (!hot) {
        return;
      }

      isSwapping = true;
      const accepting = boundaries.map(boundary => ({
        id: boundary.id,
        callbacks: hot.callbacksOf(boundary)
      }));
      for (const id of invalidated) {
        await hot.dispose(id);
        invalidate(id);
      }
      for (const { id, callbacks } of accepting) {
        const updated = await load(id);
        for (const callback of callbacks) {
          await callback(updated);
        }
      }
      settle();
    },
    /** Takes the code of a command, which spares fetching it. */
    supply(modules: PushedModule[]) {
      for (const { id, code } of modules) {
        supplied.set(id, code);
      }
    },
    /** Drops the code no import asked for. */
    discardSupplied: () => supplied.clear(),
    load,
    close() {
      apis().delete(token);
      fetches().delete(token);
      hotRegistry().delete(token);
      removeExportSource?.();
      tracked?.close();
      forgetModules(ownMark);
      versions.clear();
      unloaded.clear();
      supplied.clear();
    }
  };
}
