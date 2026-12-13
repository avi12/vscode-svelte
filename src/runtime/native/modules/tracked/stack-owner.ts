// Whether the call that is about to make a handle is the extension's, and which module being evaluated makes it. The
// host is shared, so the nearest caller that is neither Node nor this runtime decides

import path from "node:path";
import { fileURLToPath } from "node:url";

import type { Handles } from "#runtime/live/handles/registry.ts";

import type { Below, Claimant, Owner } from "./process-handles.ts";

/** The file of the function evaluator, whose frames separate a module from the one that imported it. */
const EVALUATOR_FILE = "function-evaluator.";

/** How many frames of a stack are looked at. */
const STACK_FRAMES = 40;
/** The location at the end of a frame: a file URL or a path, then line and column. */
const LOCATION = /(?:\(|at (?:async )?)((?:file:\/\/|node:|[A-Za-z]:[\\/]|\/)[^()]*?):\d+:\d+\)?$/u;
/** Node's own `fetch`: what it makes serves its pool, which the whole host shares, whoever asked first. */
const NODE_FETCH = "node:internal/deps/undici/";
/** The owner of a connection a session holds: no generation's end reaches it, as with `handles.lasting`. */
const SESSION = Object.freeze({
  key: "lasting",
  file: "lasting"
});
const RUNTIME_FOLDER = `${path.resolve(__dirname, "../../..")}${path.sep}`;

/** The stack frames above a function, as the files and lines that called it. */
function callersOf(below: Below) {
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = STACK_FRAMES;
  const holder = { stack: "" };
  Error.captureStackTrace(holder, below);
  const { stack } = holder;
  Error.stackTraceLimit = limit;
  return stack.split("\n").flatMap(frame => {
    const location = LOCATION.exec(frame)?.[1];
    return location === undefined ? [] : [location];
  });
}

/** The file part of a stack frame's location. */
function fileOf(location: string) {
  if (!location.startsWith("file:")) {
    return location.startsWith("node:") ? location : path.resolve(location);
  }

  return fileURLToPath(location.split("?")[0] ?? location);
}

/** Names the owner of a handle from the stack that created it, for calls that carry no async context. */
export function createStackOwner({
  handles,
  isDependency,
  fetch: ownFetch,
  onRead
}: {
  handles: Handles;
  isDependency: ((file: string) => boolean) | undefined;
  fetch: typeof fetch | undefined;
  /** Told of a file a project module reads, with the module's file. */
  onRead?: ((read: { module: string; file: string }) => void) | undefined;
}) {
  /** The files of the project's modules. */
  const files: Set<string> = new Set();
  /** The versions not evaluated yet, by URL. */
  const pending: Map<string, string> = new Map();

  /** The outermost module being evaluated is the one that runs the statement. */
  function evaluatingIn(stack: string[]) {
    // A function-format module runs inside its importer's call, so the stack goes on into the importer: the
    // evaluator is where this module's own part ends
    const own = stack.findIndex(location => fileOf(location).includes(EVALUATOR_FILE));
    const callers = own < 0 ? stack : stack.slice(0, own);
    for (const location of callers.toReversed()) {
      for (const [url, file] of pending) {
        const isNamed = location === url || fileOf(location) === file;
        if (isNamed) {
          return {
            key: url,
            file
          };
        }
      }
    }
    return undefined;
  }

  return {
    added({ url, file }: { url: string; file: string }) {
      files.add(path.resolve(file));
      pending.set(url, path.resolve(file));
    },
    settled(url: string) {
      pending.delete(url);
    },
    claim({ isFrequent, below }: Parameters<Claimant>[0]) {
      // A stack costs too much for every timer of the host, so only code entered as the extension's is looked at
      const isSkipped = isFrequent && pending.size === 0 && !handles.isEntered();
      if (isSkipped) {
        return undefined;
      }

      const callers = callersOf(below);
      const called = callers.map(fileOf);
      const index = called.findIndex(file => !file.startsWith("node:") && !file.startsWith(RUNTIME_FOLDER));
      const isPooled = called.slice(0, index).some(file => file.startsWith(NODE_FETCH));
      if (isPooled) {
        return undefined;
      }

      const caller = called[index];
      const isOwn = caller !== undefined && (files.has(caller) || isDependency?.(caller) === true);
      if (!isOwn) {
        return undefined;
      }

      const module = evaluatingIn(callers);
      const owner: Owner = {
        own: ({ handle, cancel, isResource }) =>
          handles.own({
            handle,
            cancel,
            module: isResource ? SESSION : module
          }),
        forget: handle => handles.forget(handle),
        fetch: ownFetch,
        read(file) {
          if (files.has(caller)) {
            onRead?.({
              module: caller,
              file
            });
          }
        }
      };
      return owner;
    }
  };
}
