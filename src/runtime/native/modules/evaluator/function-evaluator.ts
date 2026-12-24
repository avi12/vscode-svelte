// Evaluates host modules as functions instead of native ECMAScript modules: Node never unloads an ES module, so each
// edited version stayed for the window's life, while a function and what it made are collected once nothing holds
// them. The code comes transformed as Vite's ssrTransform writes it (imports through `__vite_ssr_import__`, exports as
// getters), the contract `vite/module-runner`'s evaluator runs; the registry keeps one record per module, the newest

import path from "node:path";
import { compileFunction, constants } from "node:vm";

import {
  assertSupported,
  computedSpecifier,
  ImportType,
  isJsonFile,
  requiredUrl,
  resolveUrl,
  sourceIdOf
} from "./import-request.ts";
import type { ImportAttributes, ResolvePackage } from "./import-request.ts";
import { Absence, createNamespace } from "./namespace.ts";
import type { Namespace } from "./namespace.ts";
import { createForwarders } from "./versions/forwarders.ts";
import { createInstanceTracker } from "./versions/instance-tracker.ts";
import type { MigrationReport } from "./versions/instance-tracker.ts";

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
  "__vite_ssr_class__"
] as const;
/** Before a module's code, on its first line, so its lines stay the server's: the body may `await`. */
export const FUNCTION_PROLOGUE = '"use strict";return (async()=>{';
/** After a module's code, on a line of its own, so a closing line comment ends before it. */
export const FUNCTION_EPILOGUE = "\n})();";

/** A module's exports, and what tells why it lacks one. */
type Exporter = Pick<ReturnType<typeof createNamespace>, "exports" | "absenceOf">;

type ModuleRecord = Exporter & {
  url: string;
  done: Promise<unknown>;
};

type StaticRequest = ImportRequest & {
  /** The names it takes, `default` among them. */
  names: string[];
  /** The modules whose run waits for it. */
  chain: ReadonlySet<string>;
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
  onMigrated?: ((report: MigrationReport & { id: string }) => void) | undefined;
  /** Loads the project module an `import()` reaches, which the code of the importer may not name; its exports. */
  loadDynamic?: ((parts: { importer: string; id: string }) => Promise<Namespace>) | undefined;
  /** Told the exports of each version as it starts to run, so that what holds them can forward them to a newer one. */
  onExports?: ((parts: { id: string; exports: unknown }) => void) | undefined;
  /** What a version's `import.meta.hot` is; nothing for one that does not use it. */
  hotOf?: ((id: string) => unknown) | undefined;
}

/** What an importer that names an export the module does not have is told, as an ES module would be. */
function assertExports({
  names,
  exporter,
  id,
  importer
}: {
  names: string[];
  exporter: Exporter;
  id: string;
  importer: string;
}) {
  for (const name of names) {
    const absence = exporter.absenceOf(name);
    if (absence === Absence.AMBIGUOUS) {
      throw new SyntaxError(
        `${importer} imports "${name}" of ${id}, where two "export *" give a different one, so it exports neither`
      );
    }

    if (absence === Absence.MISSING) {
      throw new SyntaxError(
        `${importer} imports "${name}" of ${id}, which does not export it; a type is imported with "import type"`
      );
    }
  }
}

function parsedJson({ id, text }: { id: string; text: string }) {
  try {
    const value: unknown = JSON.parse(text);
    return value;
  } catch (error) {
    throw new SyntaxError(`${id}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

/** What an importer that asks for JSON gets: the value, as the default export alone. */
function jsonExporter({ id, exports }: { id: string; exports: Namespace }) {
  const namespace = createNamespace();
  if (isJsonFile(id)) {
    namespace.define({
      name: "default",
      get: () => exports["default"]
    });
  } else {
    const value = parsedJson({
      id,
      text: String(exports["default"])
    });
    namespace.define({
      name: "default",
      get: () => value
    });
  }

  namespace.complete();
  return namespace;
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
  const records: Map<string, ModuleRecord> = new Map();
  /** What importers that ask for JSON get, by the exports of the module it is read from. */
  const jsonExporters: WeakMap<Namespace, Exporter> = new WeakMap();
  function evaluate({ version, chain }: { version: FunctionVersion; chain: ReadonlySet<string> }) {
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

    const helpers = [
      exports,
      meta,
      (specifier: string, { importedNames = [], attributes = {} }: ImportMeta = {}) =>
        importStatically({
          specifier,
          names: importedNames,
          attributes,
          chain: inner,
          version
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
          name,
          latest
        }),
      (instance: object, name: string, hasPrivate: boolean) =>
        instances.track({
          id: version.id,
          name,
          instance,
          hasPrivate
        }),
      (name: string, next: Parameters<typeof instances.replace>[0]["next"]) => {
        const report = instances.replace({
          id: version.id,
          name,
          next
        });
        const isTouched = report.migrated > 0 || report.kept > 0;
        if (isTouched) {
          onMigrated?.({
            ...report,
            id: version.id
          });
        }
      }
    ];

    const record: ModuleRecord = {
      url: version.url,
      exports,
      absenceOf,
      done: Promise.resolve()
    };
    records.set(version.id, record);
    onExports?.({
      id: version.id,
      exports
    });
    record.done = Promise.resolve(run(...helpers)).then(namespace.complete);
    return record;
  }

  async function importProject({ id, chain }: { id: string; chain: ReadonlySet<string> }) {
    const version = await versionOf(id);
    const known = records.get(id);
    const record =
      known?.url === version.url
        ? known
        : evaluate({
            version,
            chain
          });
    // An import cycle answers the exports as they are, which fill in as the module runs, as ES modules' do
    if (!chain.has(id)) {
      await record.done;
    }

    return record;
  }

  /** What an import that asks for JSON gets of the module that holds it. */
  function jsonExporterOf({ id, exports }: { id: string; exports: Namespace }) {
    const known =
      jsonExporters.get(exports) ??
      jsonExporter({
        id,
        exports
      });
    jsonExporters.set(exports, known);
    return known;
  }

  async function importStatically({ specifier, names, attributes, chain, version }: StaticRequest) {
    assertSupported({
      attributes,
      specifier,
      importer: version.file
    });

    if (!isProject(specifier)) {
      return external({
        specifier,
        attributes,
        version
      });
    }

    const id = sourceIdOf({
      id: specifier,
      attributes
    });
    const record = await importProject({
      id,
      chain
    });
    const isJson = attributes["type"] === ImportType.JSON;
    const exporter = isJson
      ? jsonExporterOf({
          id: specifier,
          exports: record.exports
        })
      : record;
    // In a cycle, what the module exports is not all there yet
    if (!chain.has(id)) {
      assertExports({
        names,
        exporter,
        id: specifier,
        importer: version.file
      });
    }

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
    const { exports } = await importProject({
      id,
      chain: new Set()
    });
    return exports;
  }

  return {
    importModule,
    /**
     * Whether a version ran through. When it did not, the live instances of its classes are those of the one before,
     * and so are the functions that calls reach.
     */
    ran({ id, isApplied }: { id: string; isApplied: boolean }) {
      instances.settle({
        id,
        isApplied
      });

      if (!isApplied) {
        forwarders.drop(id);
      }
    },
    /** A swap is over: the calls of each forwarded function turn over to the version it ran. */
    settle: forwarders.settle,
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
