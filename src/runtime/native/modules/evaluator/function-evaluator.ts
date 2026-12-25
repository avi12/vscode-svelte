// Evaluates host modules as functions instead of native ECMAScript modules: Node never unloads an ES module, so each
// edited version stayed for the window's life, while a function and what it made are collected once nothing holds
// them. The code comes transformed as Vite's ssrTransform writes it (imports through `__vite_ssr_import__`, exports as
// getters), the contract `vite/module-runner`'s evaluator runs; the registry keeps one record per module, the newest

import path from "node:path";
import { compileFunction, constants } from "node:vm";

import { COMMON_JS_EXTENSION, computedSpecifier, requiredUrl, resolveUrl } from "./import-request.ts";
import type { ResolvePackage } from "./import-request.ts";
import { assertExports, createNamespace, namesOfPackage } from "./namespace.ts";
import type { Exporter, Namespace } from "./namespace.ts";
import { assertSupported, createJsonExporters, ImportType, sourceIdOf } from "./typed-imports.ts";
import type { ImportAttributes } from "./typed-imports.ts";
import { declareClass } from "./versions/emitted-class.ts";
import { createForwarders } from "./versions/forwarders.ts";
import { waitFor } from "./versions/import-waits.ts";
import type { Waiter } from "./versions/import-waits.ts";
import { createInstanceTracker } from "./versions/instance-tracker.ts";
import type { Constructor, MigrationReport } from "./versions/instance-tracker.ts";
import { createModuleRuns } from "./versions/module-runs.ts";
import { createWaiting, isTellingOfImports, READY_HELPER } from "./versions/waiting.ts";

/** How a host module's code is evaluated. */
export const ModuleFormat = {
  /** `import()` of a versioned URL: every version stays in memory. */
  NATIVE: "native",
  /** A function per version, over code transformed as Vite's ssrTransform does: replaced versions are collected. */
  FUNCTION: "function"
} as const;

/** A value of {@link ModuleFormat}. */
export type ModuleFormat = (typeof ModuleFormat)[keyof typeof ModuleFormat];

/** The environment variable that picks the format, so a developer can compare them: `native` or `function`. */
export const MODULE_FORMAT_ENV = "VSCODE_SVELTE_MODULE_FORMAT";

/** The format the environment asks for: the function format, unless it asks for native modules. */
export function moduleFormatOfEnvironment(environment: NodeJS.ProcessEnv) {
  return environment[MODULE_FORMAT_ENV] === ModuleFormat.NATIVE ? ModuleFormat.NATIVE : ModuleFormat.FUNCTION;
}

/** The names Vite's ssrTransform gives what the transformed code reaches, in the order the function takes them. */
const HELPERS = [
  "__vite_ssr_exports__",
  "__vite_ssr_import_meta__",
  "__vite_ssr_import__",
  "__vite_ssr_dynamic_import__",
  "__vite_ssr_exportAll__",
  "__vite_ssr_exportName__",
  "__vite_ssr_forward__",
  "__vite_ssr_track__",
  "__vite_ssr_class__",
  READY_HELPER
] as const;
/** Before a module's code, on its first line, so its lines stay the server's: the body may `await`. */
export const FUNCTION_PROLOGUE = '"use strict";return (async()=>{';
/** After a module's code, on a line of its own, so a closing line comment ends before it. */
export const FUNCTION_EPILOGUE = "\n})();";

type ModuleRecord = Exporter &
  Waiter & {
    url: string;
    done: Promise<unknown>;
    /** Whether its code ran to the end. */
    isRun: boolean;
    waiting: ReturnType<typeof createWaiting>;
  };

type StaticRequest = ImportRequest & {
  /** The names it takes, `default` among them. */
  names: string[];
  /** The modules whose run waits for it. */
  chain: ReadonlySet<string>;
  importer: ModuleRecord;
  /** Whether the importer's code says that it has all its imports; otherwise each is waited for to its end. */
  isTelling: boolean;
};

/** What the server says of a static import besides its specifier. */
interface ImportMeta {
  /** The names it takes, `default` among them; none for `import "x"` and `import * as`. */
  importedNames?: string[];
  attributes?: ImportAttributes;
}

/** The second argument of an `import()`. */
interface ImportCallOptions {
  with?: ImportAttributes;
}

/** An import that a version of a module makes. */
interface ImportRequest {
  specifier: string;
  version: FunctionVersion;
  attributes: ImportAttributes;
}

/** One version of one module, as the graph serves it. */
export interface FunctionVersion {
  id: string;
  url: string;
  file: string;
}

interface Start {
  id: string;
  /** The modules whose run waits for it. */
  chain: ReadonlySet<string>;
  /** The number of the load it is part of. */
  load: number;
}

interface EvaluatorParts {
  /** The current version of a project module, made when there is none. */
  versionOf: (id: string) => Promise<FunctionVersion>;
  /** The code of a version the evaluator has not run, prologue and epilogue included; taken once. */
  takeSource: (url: string) => string | undefined;
  /**
   * What a specifier that is not a project file answers: `vscode`, a tracked builtin, a package. Imports natively as
   * if from the version's own file by default, so the loader hooks and Node's resolution treat it as a native module.
   */
  external?: ((request: ImportRequest) => Promise<unknown>) | undefined;
  /** What a module's `import.meta.resolve` answers for a package. */
  resolvePackage?: ResolvePackage | undefined;
  /** Whether a specifier names a project file. */
  isProject: (specifier: string) => boolean;
  /** Told what a new version of a class did to the live instances of the one before it. */
  onMigrated?: ((report: MigrationReport) => void) | undefined;
  /** Loads the project module an `import()` reaches, which the code of the importer may not name; its exports. */
  loadDynamic?: ((parts: { importer: string; id: string }) => Promise<Namespace>) | undefined;
  /** Told the exports of each version as it starts to run, so that what holds them can forward them to a newer one. */
  onExports?: ((parts: { id: string; exports: unknown }) => void) | undefined;
  /** What a version's `import.meta.hot` is; nothing for one that does not use it. */
  hotOf?: ((id: string) => unknown) | undefined;
}

/**
 * Runs project modules as functions, one record per module: a newer version replaces the record, so the one before
 * it and everything only it held can be collected.
 *
 * @example
 * const evaluator = functionEvaluator({ versionOf, takeSource, external, isProject });
 * const exported = await evaluator.importModule("/project/entry.ts");
 */
export function functionEvaluator(parts: EvaluatorParts) {
  const { versionOf, takeSource, isProject, hotOf, loadDynamic, onExports, onMigrated } = parts;
  const { external = importFrom, resolvePackage = requiredUrl } = parts;
  const instances = createInstanceTracker();
  const forwarders = createForwarders();
  const runs = createModuleRuns();
  const records: Map<string, ModuleRecord> = new Map();
  /** What importers that ask for JSON get, by the exports of the module it is read from. */
  const jsonExporterOf = createJsonExporters();
  let loadCount = 0;
  let startCount = 0;

  function evaluate({ version, chain, load }: Omit<Start, "id"> & { version: FunctionVersion }) {
    const source = takeSource(version.url);
    if (source === undefined) {
      throw new Error(`No code for ${version.url}`);
    }

    const namespace = createNamespace();
    const { exports, absenceOf } = namespace;
    const inner = new Set(chain).add(version.id);
    const meta = {
      url: version.url,
      filename: version.file,
      dirname: path.dirname(version.file),
      resolve: (specifier: string) =>
        resolveUrl({
          specifier,
          parent: version.url,
          resolvePackage
        }),
      hot: hotOf?.(version.id)
    };
    const run: unknown = compileFunction(source, [...HELPERS], {
      filename: version.url,
      // An `import()` in what the module gives to `eval` or `new Function` is Node's
      importModuleDynamically: constants.USE_MAIN_CONTEXT_DEFAULT_LOADER
    });
    if (!(run instanceof Function)) {
      throw new TypeError(`${version.url} did not compile to a function`);
    }

    const current = runs.begin(version);
    const waiting = createWaiting();
    startCount += 1;
    const record: ModuleRecord = {
      url: version.url,
      exports,
      absenceOf,
      done: Promise.resolve(),
      isRun: false,
      waiting,
      load,
      start: startCount,
      waits: new Set()
    };
    const helpers = [
      exports,
      meta,
      (specifier: string, { importedNames = [], attributes = {} }: ImportMeta = {}) =>
        importStatically({
          specifier,
          names: importedNames,
          attributes,
          chain: inner,
          version,
          importer: record,
          isTelling: isTellingOfImports(source)
        }),
      (specifier: unknown, options?: ImportCallOptions) =>
        importDynamically({
          specifier: String(specifier),
          attributes: options?.with ?? {},
          version
        }),
      namespace.exportAll,
      (name: string, get: () => unknown) =>
        namespace.define({
          name,
          get
        }),
      (name: string, latest: Parameters<typeof forwarders.forward>[0]["latest"]) =>
        forwarders.forward({
          id: version.id,
          run: current,
          name,
          latest
        }),
      instances.trackerOf(version.id),
      (name: string, declared: Constructor, hasPrivate?: boolean, fill?: (instance: object) => void) => {
        current.classes.set(name, declared);
        declareClass({
          type: declared,
          hasPrivate,
          fill
        });
      },
      waiting.ready
    ];

    records.set(version.id, record);
    onExports?.({
      id: version.id,
      exports
    });
    record.done = Promise.resolve(run(...helpers)).then(() => {
      if (path.extname(version.id) === COMMON_JS_EXTENSION) {
        namespace.exportAll({ ...Object(exports["default"]) });
      }

      namespace.complete();
      record.isRun = true;
    });
    return record;
  }

  /** The record of a project module's current version, whose code runs from here on when it had not. */
  async function startProject({ id, chain, load }: Start) {
    const version = await versionOf(id);
    const known = records.get(id);
    return known?.url === version.url
      ? known
      : evaluate({
          version,
          chain,
          load
        });
  }

  /** What an import that asks for JSON gets of the module that holds it. */
  async function importStatically({
    specifier,
    names,
    attributes,
    chain,
    version,
    importer,
    isTelling
  }: StaticRequest) {
    assertSupported({
      attributes,
      specifier,
      importer: version.file
    });

    if (!isProject(specifier)) {
      return namesOfPackage({
        namespace: await external({
          specifier,
          attributes,
          version
        }),
        names,
        attributes,
        specifier,
        importer: version.file
      });
    }

    const id = sourceIdOf({
      id: specifier,
      attributes
    });
    const record = await startProject({
      id,
      chain,
      load: importer.load
    });
    const isJson = attributes["type"] === ImportType.JSON;
    const exporter = isJson
      ? jsonExporterOf({
          id: specifier,
          exports: record.exports
        })
      : record;
    // An import cycle answers the exports as they are, which fill in as the module runs, as ES modules' do
    if (chain.has(id)) {
      return exporter.exports;
    }

    const done = waitFor({
      from: importer,
      to: record,
      done: record.done.then(() =>
        assertExports({
          names,
          exporter,
          id: specifier,
          importer: version.file
        })
      )
    });
    await (isTelling
      ? importer.waiting.start({
          done,
          isOnHold: record.waiting.isOnHold
        })
      : done);
    return exporter.exports;
  }

  /** `import()`, whose specifier is the server's when the code has it as a literal, and the module's own otherwise. */
  async function importDynamically({ specifier, attributes, version }: ImportRequest) {
    assertSupported({
      attributes,
      specifier,
      importer: version.file
    });
    const file = computedSpecifier({
      specifier,
      attributes,
      parent: version.url,
      resolvePackage
    });
    if (!isProject(file)) {
      return external({
        specifier: file,
        attributes,
        version
      });
    }

    const id = sourceIdOf({
      id: file,
      attributes
    });
    const exports = await (loadDynamic?.({
      importer: version.id,
      id
    }) ?? importModule(id));
    if (attributes["type"] !== ImportType.JSON) {
      return exports;
    }

    return jsonExporterOf({
      id: file,
      exports
    }).exports;
  }

  /** The exports of the current version of a project module, run first when it has not. */
  async function importModule(id: string) {
    loadCount += 1;
    const { exports, done } = await startProject({
      id,
      chain: new Set(),
      load: loadCount
    });
    await done;
    return exports;
  }

  return {
    importModule,
    /** Whether the code of a version ran to the end. */
    hasRun({ id, url }: Pick<FunctionVersion, "id" | "url">) {
      const record = records.get(id);
      return record?.url === url && record.isRun;
    },
    /** The load that reached a version is over. When it failed, nothing ever turns over to what the version declared. */
    loaded: runs.end,
    /**
     * A swap is over: calls of a module's functions, and the live instances of its classes, turn over to the version it
     * ran. Those of the modules in `held`, which something still runs the version before of, wait for the swap that
     * replaces that too.
     */
    settle(held: ReadonlySet<string> = new Set()) {
      for (const turned of runs.settle(held)) {
        forwarders.turnOver(turned);
        for (const report of instances.turnOver(turned)) {
          onMigrated?.(report);
        }
      }
    },
    /** The version of each module that ran last, by id. */
    evaluatedUrls: () => new Map([...records].map(([id, record]) => [id, record.url]))
  };
}

/** `import()` as if written in the version's file: its URL is the referrer the loader hooks and Node resolve from. */
function importFrom({ specifier, attributes, version }: ImportRequest) {
  const run: unknown = compileFunction("return import(specifier, options)", ["specifier", "options"], {
    filename: version.url,
    importModuleDynamically: constants.USE_MAIN_CONTEXT_DEFAULT_LOADER
  });
  if (!(run instanceof Function)) {
    throw new TypeError(`${version.url} could not import`);
  }

  return Promise.resolve(run(specifier, { with: attributes }));
}
