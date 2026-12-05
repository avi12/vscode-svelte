// @ts-check
// Maps the stack frames of the host modules back to their sources. Node's own source map support is a setting of the
// whole process, which the extension host shares, so only the frames of these modules are rewritten here
"use strict";
const { SourceMap } = require("node:module");

/** The global by which every copy of this module shares one hook, as a signal requires a new copy. */
const STATE_KEY = "vscodeHotStackTraces";
/** A frame's location in a module version: the version's URL, its line and its column. */
const LOCATION = /(file:\/\/\S*?\?vscode-hot=[\w-]+(?:&[^\s():]*)?):(\d+):(\d+)/g;
const INLINE_MAP = /\n\/\/# sourceMappingURL=data:application\/json;(?:charset=[\w-]+;)?base64,([A-Za-z0-9+/=]+)\s*$/;

/**
 * @typedef {object} TracedModule
 * @property {string} versionsOf What all versions of one module of one graph share.
 * @property {string} url How the version's frames name it.
 * @property {string} file The source's path.
 * @property {string} code What Node evaluates.
 * @property {number} preambleLength How much of the first line the loader added.
 */
/** @typedef {TracedModule & { hasRun?: boolean, map?: SourceMap | null }} Traced */
/** @typedef {Parameters<NonNullable<typeof Error.prepareStackTrace>>} FormatterArguments V8's error and its frames. */
/** @typedef {typeof Error.prepareStackTrace} Formatter */
/**
 * @typedef {object} State
 * @property {Map<string, Traced>} modules By URL, oldest first.
 * @property {number} runs How many stacks went through the hook.
 * @property {Formatter} previous What formatted stacks before the hook.
 * @property {NonNullable<Formatter>} hook What is installed.
 * @property {(parameters: FormatterArguments) => unknown} format The latest copy's, so an edit of it applies to the
 *   installed hook.
 */

/** @returns {State | undefined} */
function installed() {
  return Object(globalThis)[STATE_KEY];
}

/** @param {Traced} module Its source map, parsed once, or `null` for code that only had its types blanked. */
function mapOf(module) {
  if (module.map === undefined) {
    const encoded = INLINE_MAP.exec(module.code)?.[1];
    module.map = encoded ? new SourceMap(JSON.parse(Buffer.from(encoded, "base64").toString())) : null;
  }

  return module.map;
}

/** @param {{ module: Traced, line: number, column: number }} location One in the evaluated code, counted from 1. */
function sourceLocation({ module, line, column }) {
  const generatedColumn = line === 1 ? column - module.preambleLength : column;
  const entry = mapOf(module)?.findEntry(line - 1, Math.max(generatedColumn - 1, 0));
  if (entry && "originalLine" in entry) {
    return `${module.file}:${entry.originalLine + 1}:${entry.originalColumn + 1}`;
  }

  return `${module.file}:${line}:${generatedColumn}`;
}

/** @param {{ stack: string, modules: Map<string, Traced> }} parts */
function rewrite({ stack, modules }) {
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

/** @param {FormatterArguments} parameters */
function format(parameters) {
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

  /** @type {State} */
  const state = {
    modules: new Map(),
    runs: 0,
    previous: Error.prepareStackTrace,
    format,
    hook(...parameters) {
      state.runs += 1;
      return state.format(parameters);
    }
  };
  Object(globalThis)[STATE_KEY] = state;
  Error.prepareStackTrace = state.hook;
  return state;
}

/**
 * Puts back what formatted stacks before. A hook someone has wrapped since stays, with nothing left to rewrite.
 * @param {State} state
 */
function uninstall(state) {
  if (Error.prepareStackTrace !== state.hook) {
    return;
  }

  // `previous` may be none at all, which the property's type does not say
  Object.assign(Error, { prepareStackTrace: state.previous });
  Object(globalThis)[STATE_KEY] = undefined;
}

/** @type {boolean | undefined} */
let isHooked;

/** Whether stacks go through the hook, as another formatter may have replaced it since. */
function isMapping() {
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
 * @param {TracedModule} module
 */
function traceModule(module) {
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

/** @param {string} url A version that was part of an import that succeeded. */
function markRun(url) {
  const module = installed()?.modules.get(url);
  if (module) {
    module.hasRun = true;
  }
}

/** @param {string} mark What the URLs of a closed graph hold. The last graph to close takes the hook with it. */
function forgetModules(mark) {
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

// A copy required anew takes over a hook that is installed already
const running = installed();
if (running) {
  running.format = format;
}

module.exports = {
  forgetModules,
  isMapping,
  markRun,
  traceModule
};
