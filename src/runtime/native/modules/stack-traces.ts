// Maps the stack frames of the host modules back to their sources. Node's own source map support is a setting of the
// whole process, which the extension host shares, so only the frames of these modules are rewritten here

import { SourceMap } from "node:module";

/** The global by which every copy of this module shares one hook, as a signal requires a new copy. */
const STATE_KEY = "vscodeHotStackTraces";
/** A frame's location in a module version: the version's URL, its line and its column. */
const LOCATION = /(file:\/\/\S*?\?vscode-hot=[\w-]+(?:&[^\s():]*)?):(\d+):(\d+)/g;
/** A string of the code, or what is neither one nor the end of a statement. */
const STATEMENT = String.raw`(?:"(?:[^"\\\n]|\\.)*"|[^";\n])*;`;
/**
 * What the server puts before a module's first line in the function format, which no source map knows of: the binding
 * of its functions, its exports and its imports.
 */
const HEADER = new RegExp(
  String.raw`^(?:(?:\S+ = __vite_ssr_forward__|__vite_ssr_exportName__|(?:const \S+ = await )?__vite_ssr_import__|__vite_ssr_exportAll__)\(${STATEMENT})+`,
  "u"
);
const INLINE_MAP = /\n\/\/# sourceMappingURL=data:application\/json;(?:charset=[\w-]+;)?base64,([A-Za-z0-9+/=]+)\s*$/;

interface TracedModule {
  /** What all versions of one module of one graph share. */
  versionsOf: string;
  /** How the version's frames name it. */
  url: string;
  /** The source's path. */
  file: string;
  /** The server's code, whose last line may be its source map. */
  code: string;
  /** How much the loader put before it, all of it on the first line. */
  preambleLength: number;
}
type Traced = TracedModule & {
  hasRun?: boolean;
  map?: SourceMap | null;
};
/** V8's error and its frames. */
type FormatterArguments = Parameters<NonNullable<typeof Error.prepareStackTrace>>;
type Formatter = typeof Error.prepareStackTrace;
interface State {
  /** By URL, oldest first. */
  modules: Map<string, Traced>;
  /** How many stacks went through the hook. */
  runs: number;
  /** What formatted stacks before the hook. */
  previous: Formatter;
  /** What is installed. */
  hook: NonNullable<Formatter>;
  /**
   * The latest copy's, so an edit of it applies to the
   * installed hook.
   */
  format: (parameters: FormatterArguments) => unknown;
}

function isState(value: unknown): value is State {
  return (
    typeof value === "object" &&
    value !== null &&
    "modules" in value &&
    value.modules instanceof Map &&
    "runs" in value &&
    typeof value.runs === "number" &&
    "previous" in value &&
    "hook" in value &&
    typeof value.hook === "function" &&
    "format" in value &&
    typeof value.format === "function"
  );
}

function installed() {
  const found: unknown = Object.getOwnPropertyDescriptor(globalThis, STATE_KEY)?.value;
  return isState(found) ? found : undefined;
}

/** The source map of a module, parsed at its first use. */
function mapOf(module: Traced) {
  if (module.map === undefined) {
    const encoded = INLINE_MAP.exec(module.code)?.[1];
    module.map = encoded ? new SourceMap(JSON.parse(Buffer.from(encoded, "base64").toString())) : null;
  }

  return module.map;
}

/** The source position that a position in a compiled module came from. */
function sourceLocation({ module, line, column }: { module: Traced; line: number; column: number }) {
  const headerLength = line === 1 ? module.preambleLength + (HEADER.exec(module.code)?.[0].length ?? 0) : 0;
  const generatedColumn = Math.max(column - headerLength, 1);
  const entry = mapOf(module)?.findEntry(line - 1, generatedColumn - 1);
  if (entry && "originalLine" in entry) {
    return `${module.file}:${entry.originalLine + 1}:${entry.originalColumn + 1}`;
  }

  return `${module.file}:${line}:${generatedColumn}`;
}

function rewrite({ stack, modules }: { stack: string; modules: Map<string, Traced> }) {
  return stack.replace(LOCATION, (location, url, line, column) => {
    const module = modules.get(url);
    return module
      ? sourceLocation({
          module,
          line: Number(line),
          column: Number(column)
        })
      : location;
  });
}

function format(parameters: FormatterArguments) {
  const [error, trace] = parameters;
  const state = installed();
  const stack = state?.previous
    ? state.previous.call(Error, error, trace)
    : [Error.prototype.toString.call(error), ...trace.map(site => `    at ${site}`)].join("\n");
  if (!state || typeof stack !== "string") {
    return stack;
  }

  try {
    return rewrite({
      stack,
      modules: state.modules
    });
  } catch {
    // A map that cannot be read must not cost the error its stack
    return stack;
  }
}

/** Puts the hook around whatever formats stacks now, such as VS Code's own. */
function install() {
  const existing = installed();
  if (existing) {
    existing.format = format;
    return existing;
  }

  const state: State = {
    modules: new Map(),
    runs: 0,
    previous: Error.prepareStackTrace,
    format,
    hook(...parameters) {
      state.runs += 1;
      return state.format(parameters);
    }
  };
  Object.assign(globalThis, { [STATE_KEY]: state });
  Error.prepareStackTrace = state.hook;
  return state;
}

/** Puts back what formatted stacks before. A hook someone has wrapped since stays, with nothing left to rewrite. */
function uninstall(state: State) {
  if (Error.prepareStackTrace !== state.hook) {
    return;
  }

  // `previous` may be none at all, which the property's type does not say
  Object.assign(Error, { prepareStackTrace: state.previous });
  Object.assign(globalThis, { [STATE_KEY]: undefined });
}

let isHooked: boolean | undefined;

/** Whether stacks go through the hook, as another formatter may have replaced it since. */
export function isMapping() {
  const state = installed();
  if (!state) {
    return false;
  }

  if (isHooked === undefined) {
    const before = state.runs;
    void new Error("Where the stacks go").stack;
    isHooked = state.runs > before;
    // One answer for everything asked in the same turn
    queueMicrotask(() => {
      isHooked = undefined;
    });
  }

  return isHooked;
}

/**
 * Takes a new version of a module. Of its earlier ones only the newest stays, and the newest that ran, which may be
 * the one still running after a broken edit, so edits do not pile maps up.
 */
export function traceModule(module: TracedModule) {
  const { modules } = install();
  const earlier = [...modules.values()].filter(({ versionsOf }) => versionsOf === module.versionsOf);
  const kept = new Set([earlier.at(-1), earlier.findLast(({ hasRun }) => hasRun)]);
  for (const version of earlier) {
    if (!kept.has(version)) {
      modules.delete(version.url);
    }
  }

  modules.set(module.url, module);
}

/** Marks the modules loaded from now on as belonging to this run. */
export function markRun(url: string) {
  const module = installed()?.modules.get(url);
  if (module) {
    module.hasRun = true;
  }
}

/** Drops the modules of a run that ended. */
export function forgetModules(mark: string) {
  const state = installed();
  if (!state) {
    return;
  }

  for (const url of state.modules.keys()) {
    if (url.includes(mark)) {
      state.modules.delete(url);
    }
  }

  if (state.modules.size === 0) {
    uninstall(state);
  }
}

function takeOverHook() {
  const running = installed();
  if (running) {
    running.format = format;
  }

  return running !== undefined;
}

/** Whether this copy, required anew, took over a hook that was installed already. */
export const HAS_TAKEN_OVER = takeOverHook();
