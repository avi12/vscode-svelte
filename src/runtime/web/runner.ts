// Runs the host modules in a web worker, which has no module loader to hook: each version is a function made from the
// code the bridge sends. The swapper reads it as it reads the Node engine's graph

import type { Handles } from "#runtime/live/handles/registry.ts";
import { createTimers } from "#runtime/live/handles/timers.ts";
import { assertExports, createNamespace } from "#runtime/native/modules/evaluator/namespace.ts";
import type { Exporter } from "#runtime/native/modules/evaluator/namespace.ts";
import {
  assertSupported,
  createJsonExporters,
  ImportType,
  sourceIdOf
} from "#runtime/native/modules/evaluator/typed-imports.ts";
import type { ImportAttributes } from "#runtime/native/modules/evaluator/typed-imports.ts";
import { timersPreamble } from "#runtime/native/modules/preambles/timers-preamble.ts";
import { installPolyfills, largeGlobalsPreamble } from "#runtime/native/polyfills/polyfills.ts";
import { membersOf } from "#runtime/shared/zod/shapes.ts";

import { builtinModule } from "./builtin-modules.ts";
import { importMetaOf } from "./import-meta.ts";
import { ATTRIBUTES_MARK, AWAIT_HOOKS } from "./protocol.ts";
import type { ComputedImport, DependencyCode } from "./protocol.ts";
import { pauseScopes, resumeScopes } from "./shims/suspensions.ts";

/** The server's mark of a dependency, followed by its file URL. */
const EXTERNAL_PREFIX = "external:";
const VSCODE_SPECIFIER = "vscode";
/** The parameter by which a module reaches its timer functions. */
const TIMERS = "vscodeHotTimers";
/** A module id of the server: an absolute path, with or without a drive. */
const PROJECT_ID = /^(?:[A-Za-z]:)?\//u;
/** What Vite's `moduleRunnerTransform` has a module call: the parameters of the function its code becomes. */
const HOOK = {
  IMPORT: "__vite_ssr_import__",
  DYNAMIC_IMPORT: "__vite_ssr_dynamic_import__",
  EXPORT_NAME: "__vite_ssr_exportName__",
  EXPORT_ALL: "__vite_ssr_exportAll__",
  META: "__vite_ssr_import_meta__"
} as const;

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

/** An import that a module makes. */
interface ImportRequest {
  specifier: string;
  attributes: ImportAttributes;
  /** The names that a declaration takes, `default` among them */
  names?: string[] | undefined;
}

/** What a module's `import` declarations and `import()` answer. */
type Importing = (request: ImportRequest) => Promise<unknown>;

/** What the server says of a declaration besides its specifier. */
interface ImportMeta {
  importedNames?: string[];
}

/** The options `import()` takes. */
interface ImportOptions {
  with?: ImportAttributes;
}

/** What an import finds. */
interface Imported {
  exports: object;
  /** Why it lacks a name, of a module whose exports are all known. */
  absenceOf?: Exporter["absenceOf"];
}

/** The parameters by which a module's code fills its namespace. */
function exportHooks({ define, exportAll }: ReturnType<typeof createNamespace>) {
  return {
    [HOOK.EXPORT_NAME]: (...[name, get]: [name: string, get: () => unknown]) =>
      define({
        name,
        get
      }),
    [HOOK.EXPORT_ALL]: exportAll
  };
}

/** The parameters by which a module imports: as a declaration does, and as `import()`. */
function importHooks(importing: Importing) {
  return {
    async [HOOK.IMPORT](...[written, meta]: [written: string, meta?: ImportMeta]) {
      const [specifier = "", attributes = "{}"] = written.split(ATTRIBUTES_MARK);
      return importing({
        specifier,
        attributes: JSON.parse(attributes),
        names: meta?.importedNames
      });
    },
    [HOOK.DYNAMIC_IMPORT]: async (...[specifier, options]: [specifier: unknown, options?: ImportOptions]) =>
      importing({
        specifier: String(specifier),
        attributes: options?.with ?? {}
      })
  };
}

/** Runs `code`, a function's body, with the values that `scope` names. */
function runCode({ code, scope, name }: { code: string; scope: Record<string, unknown>; name: string }) {
  const run = new AsyncFunction(...Object.keys(scope), `${code}\n//# sourceURL=${name}`);
  return run(...Object.values(scope));
}

/** One version of one module; the swapper reads it as {@link import("../host/module-graph.ts").HostModule}. */
interface WebModule extends Exporter {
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
  /** Its evaluation, which answers it */
  running: Promise<WebModule> | undefined;
  /** What it runs, which stands for the source a web worker cannot read */
  code?: string;
}
interface WebRunnerParts {
  /** The code of a module, transformed to a function's body */
  fetchModule: (id: string) => Promise<string>;
  /** The bundle of a dependency */
  fetchDependency: (url: string) => Promise<DependencyCode>;
  /** The id of the project module that a computed specifier names, if there is one */
  resolveComputed: (computed: ComputedImport) => Promise<string | undefined>;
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
export function createWebRunner(parts: WebRunnerParts) {
  const { fetchModule, fetchDependency, resolveComputed, api, preamble, fetch, handles } = parts;
  const modules: Map<string, WebModule> = new Map();
  /** Kept apart from the modules, so a new version knows who imports it. */
  const importers: Map<string, Set<string>> = new Map();

  const dependencies: Map<string, Promise<unknown>> = new Map();

  /** The version of each module that ran last. */
  const ran: Map<string, WebModule> = new Map();
  /** Names each version, for what it owns. */
  const keys: WeakMap<WebModule, string> = new WeakMap();

  const evaluated: WeakSet<WebModule> = new WeakSet();
  const jsonExporterOf = createJsonExporters();
  let versionCount = 0;
  handles?.addExportSource(() => [...modules].map(([id, module]) => [id, module.exports]));
  installPolyfills();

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

  /** What the web extension host itself answers an import with. */
  function provided(specifier: string) {
    return specifier === VSCODE_SPECIFIER ? api : builtinModule(specifier);
  }

  async function evaluateDependency(url: string) {
    const { code, isCommonJs } = await fetchDependency(url);
    const namespace = createNamespace();
    const { exports } = namespace;
    function required(name: string) {
      const answer = provided(name);
      if (!answer) {
        throw new Error(`${url} requires ${name}, which a web worker does not have`);
      }

      return answer;
    }

    await runCode({
      // Strict throughout, as the built extension is
      code: `"use strict";${largeGlobalsPreamble(code)}${code}`,
      name: url,
      scope: {
        ...importHooks(async ({ specifier }) => required(specifier)),
        ...exportHooks(namespace),
        [HOOK.META]: {
          url
        },
        require: required
      }
    });

    if (!isCommonJs) {
      namespace.complete();
      return exports;
    }

    // As an ESM import of CommonJS answers: what it exports is also the default
    const { default: made } = exports;
    const assigned = Object(made);
    return "default" in assigned
      ? assigned
      : {
          ...assigned,
          default: made
        };
  }

  function dependency(url: string) {
    const known = dependencies.get(url) ?? evaluateDependency(url);
    dependencies.set(url, known);
    known.catch(() => dependencies.delete(url));
    return known;
  }

  /** What an import of `specifier` by `importer` finds. */
  async function resolve({ specifier, importer, chain }: { specifier: string; importer: string; chain: Set<string> }) {
    if (specifier.startsWith(EXTERNAL_PREFIX)) {
      return { exports: await dependency(specifier.slice(EXTERNAL_PREFIX.length)) };
    }

    const answer = provided(specifier);
    if (answer) {
      return { exports: answer };
    }

    // The server writes the ids of the specifiers it can read; one that is computed arrives as it is
    const id = PROJECT_ID.test(specifier)
      ? specifier
      : await resolveComputed({
          specifier,
          importer
        });
    if (id === undefined) {
      throw new Error(
        `${importer} imports ${specifier}, which the web extension host (a web worker) does not have: use ` +
          "`vscode.workspace.fs`, `fetch` or a browser package"
      );
    }

    importersOf(id).add(importer);
    const { exports, absenceOf } = await load({
      id,
      chain
    });
    // In a cycle, what the module exports is not all there yet
    return chain.has(id)
      ? { exports }
      : {
          exports,
          absenceOf
        };
  }

  async function evaluate({
    module,
    namespace,
    chain
  }: {
    module: WebModule;
    namespace: ReturnType<typeof createNamespace>;
    chain: Set<string>;
  }) {
    const { id } = module;
    const code = await fetchModule(id);
    module.code = code;
    const within = new Set(chain).add(id);

    async function imported({ specifier, attributes, names = [] }: ImportRequest) {
      assertSupported({
        attributes,
        specifier,
        importer: id
      });
      const found = await resolve({
        specifier: sourceIdOf({
          id: specifier,
          attributes
        }),
        importer: id,
        chain: within
      });
      const { exports, absenceOf }: Imported =
        attributes["type"] === ImportType.JSON
          ? jsonExporterOf({
              id: specifier,
              exports: membersOf(found.exports)
            })
          : found;
      if (absenceOf) {
        assertExports({
          names,
          exporter: {
            exports: membersOf(exports),
            absenceOf
          },
          id: specifier,
          importer: id
        });
      }

      return exports;
    }
    const timers = handles
      ? timersPreamble({
          code,
          timers: TIMERS
        })
      : "";
    await runCode({
      code: `"use strict";${preamble}${largeGlobalsPreamble(code)}${timers}${code}`,
      name: id,
      scope: {
        ...importHooks(imported),
        ...exportHooks(namespace),
        [HOOK.META]: importMetaOf(id),
        fetch,
        [AWAIT_HOOKS.PAUSE]: pauseScopes,
        [AWAIT_HOOKS.RESUME]: resumeScopes,
        [TIMERS]: timersOf(module)
      }
    });
    namespace.complete();
    evaluated.add(module);
    release(ran.get(id));
    ran.set(id, module);
    return module;
  }

  /** The current version of a module, evaluated once. A cycle answers it as it runs. */
  function load({ id, chain }: { id: string; chain: Set<string> }) {
    const known = modules.get(id);
    if (known?.running && !known.isStale) {
      return chain.has(id) ? Promise.resolve(known) : known.running;
    }

    const namespace = createNamespace();
    const module: WebModule = {
      id,
      file: id,
      stackName: id,
      importers: importersOf(id),
      isStale: false,
      exports: namespace.exports,
      absenceOf: namespace.absenceOf,
      running: undefined
    };
    modules.set(id, module);
    module.running = evaluate({
      module,
      namespace,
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
    async import(file: string) {
      const { exports } = await load({
        id: file,
        chain: new Set()
      });
      return exports;
    }
  };
}
