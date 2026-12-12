// The whole runtime as one set of loaded modules. All of it loads before a session takes anything over, so a module that
// is broken or partly written fails while the running session is untouched, and a session never reads a module from
// disk afterwards: it puts its own set back into `require`'s cache, which makes a rollback the very code that ran

import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { Script } from "node:vm";

import { forgetReplacedChildren } from "#runtime/host/guard/children.ts";
import { fail, messageOf, ok, Reason } from "#runtime/host/state/result.ts";

const RUNTIME = path.resolve(__dirname, "..", "..");
/** The last line the compiler writes to every module (`install/transpile/cjs.rs`). */
export const COMPLETE_MARK = "// @complete";
/** The bootstrap, which only a window reload replaces. */
const LOADER = path.join(RUNTIME, "loader.cjs");
/** Run by the web worker host, whose modules this host cannot load. */
const WEB = path.join(RUNTIME, "web") + path.sep;
/** A script of its own process, so only its syntax is checked here. */
const SCRIPTS = [path.join(RUNTIME, "native", "plugins", "sidecar.cjs")];

function isOwn(file: string) {
  return file.startsWith(RUNTIME + path.sep) && file !== LOADER;
}

/** Where the verdicts live: on the global object, as every version of this module has its own copy of it. */
const VERDICTS = Symbol.for("vscode-svelte.graph-verdicts");

/**
 * What was found of a source, by its content hash: `undefined` when it is whole, else why it is not. The same bytes
 * give the same verdict, so a file a save did not touch is not parsed again by the next session.
 */
function verdicts() {
  const holder: typeof globalThis & { [VERDICTS]?: Map<string, string | undefined> } = globalThis;
  return (holder[VERDICTS] ??= new Map());
}

/**
 * Checks that a source is whole, once per content.
 * @returns Why it is not whole
 */
export function verify({
  source,
  isScript,
  parse = parseScript
}: {
  source: string;
  isScript: boolean;
  parse?: (source: string) => void;
}) {
  const key = `${isScript ? "script" : "module"}:${createHash("sha1").update(source).digest("hex")}`;
  const known = verdicts();
  if (known.has(key)) {
    return known.get(key);
  }

  let problem;
  if (isScript) {
    try {
      parse(source);
    } catch (error) {
      problem = firstLine(error);
    }
  } else if (!source.includes(COMPLETE_MARK)) {
    problem = "has no end, so it is only partly written";
  }

  known.set(key, problem);
  return problem;
}

function firstLine(error: unknown) {
  return String(messageOf(error) ?? error).split("\n")[0];
}

function parseScript(source: string) {
  new Script(
    `(function () {${source}
})`
  );
}

/**
 * Loads one module and says what is wrong with it.
 * @returns What is wrong with it, from loading it
 */
function load(file: string) {
  const source = readFileSync(file, "utf8");
  const isScript = SCRIPTS.includes(file);
  const problem = verify({
    source,
    isScript
  });
  if (problem !== undefined) {
    return problem;
  }

  if (!isScript) {
    try {
      require(file);
    } catch (error) {
      return firstLine(error);
    }
  }

  return undefined;
}

/**
 * Loads every module of the runtime.
 * @returns `adopt` makes `require` answer these very modules
 * again; else the one line naming the broken module
 */
export function tryLoadGraph() {
  const files = readdirSync(RUNTIME, {
    recursive: true,
    encoding: "utf8"
  })
    .filter(name => name.endsWith(".cjs"))
    .map(name => path.join(RUNTIME, name))
    .filter(file => file !== LOADER && !file.startsWith(WEB));
  for (const file of files) {
    const problem = load(file);
    if (problem !== undefined) {
      const name = path.relative(RUNTIME, file).split(path.sep).join("/");
      return fail({
        kind: Reason.GRAPH_BROKEN,
        message: `${name}: ${problem}`
      });
    }
  }
  const modules = Object.entries(require.cache).filter(([file]) => isOwn(file));
  forgetReplacedChildren();
  return ok({
    adopt() {
      for (const file of Object.keys(require.cache).filter(isOwn)) {
        delete require.cache[file];
      }

      Object.assign(require.cache, Object.fromEntries(modules));
      forgetReplacedChildren();
    }
  });
}

/**
 * Loads every module of the runtime; the loader's contract is a throw.
 * @returns `adopt` makes `require` answer these very modules again
 * @throws An error whose stack is one line naming the broken module
 */
export function loadGraph() {
  const loaded = tryLoadGraph();
  if (!loaded.ok) {
    const line = loaded.error.message;
    throw Object.assign(new Error(line), { stack: line });
  }

  return loaded.value;
}
