// @ts-check
// Whether the call that is about to make a handle is the extension's, and which module being evaluated makes it. The
// host is shared, so the nearest caller that is neither Node nor this runtime decides
"use strict";
const path = require("node:path");
const { fileURLToPath } = require("node:url");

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

/** @param {Function} below The function whose callers are wanted. */
function callersOf(below) {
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

/** @param {string} location @returns {string} The file a frame names, without a version's query. */
function fileOf(location) {
  if (!location.startsWith("file:")) {
    return location.startsWith("node:") ? location : path.resolve(location);
  }

  return fileURLToPath(location.split("?")[0] ?? location);
}

/**
 * @param {object} parts
 * @param {import("../../../live/handles/registry.cjs").Handles} parts.handles
 * @param {((file: string) => boolean) | undefined} parts.isDependency
 * @param {typeof fetch | undefined} parts.fetch
 */
function createStackOwner({ handles, isDependency, fetch: ownFetch }) {
  /** The files of the project's modules. @type {Set<string>} */
  const files = new Set();
  /** The versions not evaluated yet, by URL. @type {Map<string, string>} */
  const pending = new Map();

  /** The outermost module being evaluated is the one that runs the statement. @param {string[]} callers */
  function evaluatingIn(callers) {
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
    added(/** @type {{ url: string, file: string }} */ { url, file }) {
      files.add(path.resolve(file));
      pending.set(url, path.resolve(file));
    },
    settled(/** @type {string} */ url) {
      pending.delete(url);
    },
    /** @type {import("./process-handles.cjs").Claimant} */
    claim({ isFrequent, below }) {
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
      return {
        own: ({ handle, cancel, isResource }) =>
          handles.own({
            handle,
            cancel,
            module: isResource ? SESSION : module
          }),
        forget: handle => handles.forget(handle),
        fetch: ownFetch
      };
    }
  };
}

module.exports = { createStackOwner };
