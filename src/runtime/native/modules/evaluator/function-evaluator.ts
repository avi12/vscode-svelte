// Evaluates host modules as functions instead of native ECMAScript modules: Node never unloads an ES module, so each
// edited version stayed for the window's life, while a function and what it made are collected once nothing holds
// them. The code comes transformed as Vite's ssrTransform writes it (imports through `__vite_ssr_import__`, exports as
// getters), the contract `vite/module-runner`'s evaluator runs; the registry keeps one record per module, the newest

import path from "node:path";
import { compileFunction, constants } from "node:vm";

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
  "__vite_ssr_exportName__"
] as const;
/** Before a module's code, on its first line, so its lines stay the server's: the body may `await`. */
export const FUNCTION_PROLOGUE = '"use strict";return (async()=>{';
/** After a module's code, on a line of its own, so a closing line comment ends before it. */
export const FUNCTION_EPILOGUE = "\n})();";

type Namespace = Record<string, unknown>;

interface ModuleRecord {
  url: string;
  exports: Namespace;
  done: Promise<unknown>;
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
  external?: ((request: { specifier: string; version: FunctionVersion }) => Promise<unknown>) | undefined;
  /** Whether a specifier names a project file. */
  isProject: (specifier: string) => boolean;
  /** Told the exports of each version as it starts to run, so that what holds them can forward them to a newer one. */
  onExports?: ((parts: { id: string; exports: unknown }) => void) | undefined;
  /** What a version's `import.meta.hot` is; nothing for one that does not use it. */
  hotOf?: ((id: string) => unknown) | undefined;
}

function moduleNamespace() {
  const exports: Namespace = Object.create(null);
  Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
  return exports;
}

function isNamespace(value: unknown): value is Namespace {
  return typeof value === "object" && value !== null;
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
  const { versionOf, takeSource, external = importFrom, isProject, hotOf, onExports } = parts;
  const records: Map<string, ModuleRecord> = new Map();

  function evaluate({ version, chain }: { version: FunctionVersion; chain: ReadonlySet<string> }) {
    const source = takeSource(version.url);
    if (source === undefined) {
      throw new Error(`No code for ${version.url}`);
    }

    const exports = moduleNamespace();
    const inner = new Set(chain).add(version.id);
    const meta = {
      url: version.url,
      filename: version.file,
      dirname: path.dirname(version.file),
      hot: hotOf?.(version.id)
    };
    const run: unknown = compileFunction(source, [...HELPERS], { filename: version.url });
    if (!(run instanceof Function)) {
      throw new TypeError(`${version.url} did not compile to a function`);
    }

    const record: ModuleRecord = {
      url: version.url,
      exports,
      done: Promise.resolve()
    };
    records.set(version.id, record);
    onExports?.({
      id: version.id,
      exports
    });
    record.done = Promise.resolve(
      run(
        exports,
        meta,
        (specifier: string) =>
          importSpecifier({
            specifier,
            chain: inner,
            version
          }),
        (specifier: string) =>
          importSpecifier({
            specifier,
            chain: new Set(),
            version
          }),
        (namespace: unknown) =>
          exportAll({
            exports,
            namespace
          }),
        (name: string, getter: () => unknown) =>
          Object.defineProperty(exports, name, {
            enumerable: true,
            configurable: true,
            get: getter
          })
      )
    );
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

    return record.exports;
  }

  async function importSpecifier({
    specifier,
    chain,
    version
  }: {
    specifier: string;
    chain: ReadonlySet<string>;
    version: FunctionVersion;
  }) {
    return isProject(specifier)
      ? importProject({
          id: specifier,
          chain
        })
      : external({
          specifier,
          version
        });
  }

  return {
    /** The exports of the current version of a project module, run first when it has not. */
    importModule: (id: string) =>
      importProject({
        id,
        chain: new Set()
      }),
    /** The version of each module that ran last, by id. */
    evaluatedUrls: () => new Map([...records].map(([id, record]) => [id, record.url]))
  };
}

/** `import()` as if written in the version's file: its URL is the referrer the loader hooks and Node resolve from. */
function importFrom({ specifier, version }: { specifier: string; version: FunctionVersion }) {
  const run: unknown = compileFunction("return import(specifier)", ["specifier"], {
    filename: version.url,
    importModuleDynamically: constants.USE_MAIN_CONTEXT_DEFAULT_LOADER
  });
  if (!(run instanceof Function)) {
    throw new TypeError(`${version.url} could not import`);
  }

  return Promise.resolve(run(specifier));
}

function exportAll({ exports, namespace }: { exports: Namespace; namespace: unknown }) {
  if (!isNamespace(namespace)) {
    return;
  }

  for (const name of Object.keys(namespace)) {
    if (name !== "default" && !(name in exports)) {
      Object.defineProperty(exports, name, {
        enumerable: true,
        configurable: true,
        get: () => namespace[name]
      });
    }
  }
}
