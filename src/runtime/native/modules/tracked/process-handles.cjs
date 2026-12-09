// @ts-check
// Sockets, servers, watchers, workers, process listeners and global timers end with the generation that made them,
// whether the extension or a dependency of it did. Each is noted at the one function that makes it, which passes every
// other caller in the shared extension host through untouched
"use strict";
const { syncBuiltinESMExports } = require("node:module");
const timers = require("node:timers");
const { note } = require("./note-handle.cjs");
const { patchProcesses } = require("./patch-processes.cjs");
const { patchSockets } = require("./patch-sockets.cjs");
const { patchWatchers } = require("./patch-watchers.cjs");

/**
 * @typedef {object} Owner
 * @property {(parts: { handle: unknown, cancel: () => unknown, isResource?: boolean }) => void} own  Takes a handle just made
 * @property {(handle: unknown) => void} forget  The handle ended by itself
 * @property {typeof fetch | undefined} [fetch]  The `fetch` the extension's code gets
 */
/** @typedef {(parts: { isFrequent: boolean, below: Function }) => Owner | undefined} Claimant */

/** Where the patched functions find who asks, shared by every copy of this module. */
const CLAIMANTS = Symbol.for("vscode-svelte.handle-claimants");

/** @returns {Map<string, Claimant>} */
function installed() {
  const shared = Object(globalThis);
  if (!shared[CLAIMANTS]) {
    shared[CLAIMANTS] = new Map();
    patchAll(shared[CLAIMANTS]);
  }

  return shared[CLAIMANTS];
}

/** @param {Map<string, Claimant>} claimants */
function patchAll(claimants) {
  /** @param {{ isFrequent: boolean, below: Function }} parts */
  function ownerOf(parts) {
    for (const claimant of claimants.values()) {
      const owner = claimant(parts);
      if (owner) {
        return owner;
      }
    }
    return undefined;
  }

  /**
   * Puts `around` in place of a method, keeping what the function carries, such as its `util.promisify` form.
   * @param {object} parts
   * @param {any} parts.target
   * @param {string} parts.name
   * @param {(call: { original: Function, self: any, args: any[], patched: Function }) => unknown} parts.around
   */
  function patch({ target, name, around }) {
    const original = target[name];
    if (typeof original !== "function") {
      return;
    }

    /** @this {unknown} @param {...any} args */
    function patched(...args) {
      return claimants.size === 0
        ? original.apply(this, args)
        : around({
            original,
            self: this,
            args,
            patched
          });
    }
    for (const key of Object.getOwnPropertySymbols(original)) {
      Object.defineProperty(
        patched,
        key,
        /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(original, key))
      );
    }
    target[name] = patched;
  }

  patchTimers({
    patch,
    ownerOf
  });
  patchSockets({
    patch,
    ownerOf
  });
  patchWatchers({
    patch,
    ownerOf
  });
  patchProcesses({
    patch,
    ownerOf
  });
  patch({
    target: globalThis,
    name: "fetch",
    around({ original, self, args, patched }) {
      const owner = ownerOf({
        isFrequent: true,
        below: patched
      });
      return owner?.fetch ? owner.fetch(.../** @type {Parameters<typeof fetch>} */ (args)) : original.apply(self, args);
    }
  });
  syncBuiltinESMExports();
}

/** @typedef {(parts: Parameters<Claimant>[0]) => Owner | undefined} OwnerOf */
/** @typedef {(parts: { target: any, name: string, around: (call: { original: Function, self: any, args: any[], patched: Function }) => unknown }) => void} Patch */

/** @param {{ patch: Patch, ownerOf: OwnerOf }} parts */
function patchTimers({ patch, ownerOf }) {
  const kinds = [
    {
      name: "setTimeout",
      clear: clearTimeout,
      isOnce: true
    },
    {
      name: "setInterval",
      clear: clearInterval,
      isOnce: false
    },
    {
      name: "setImmediate",
      clear: clearImmediate,
      isOnce: true
    }
  ];
  for (const target of [globalThis, timers]) {
    for (const { name, clear, isOnce } of kinds) {
      patch({
        target,
        name,
        around({ original, self, args, patched }) {
          const [callback, ...rest] = args;
          const owner =
            typeof callback === "function"
              ? ownerOf({
                  isFrequent: true,
                  below: patched
                })
              : undefined;
          if (!owner) {
            return original.apply(self, args);
          }

          /** @type {any} */
          const handle = original.call(
            self,
            isOnce
              ? /** @this {unknown} @param {...unknown} given */
                function fired(/** @type {unknown[]} */ ...given) {
                  owner.forget(handle);
                  return callback.apply(this, given);
                }
              : callback,
            ...rest
          );
          note({
            owner,
            handle,
            end: () => clear(handle)
          });
          return handle;
        }
      });
    }
  }
}

/**
 * Asks `claimant` about every handle made from now on.
 * @param {{ token: string, claimant: Claimant }} parts
 * @returns {() => void} Stops asking.
 */
function claimWith({ token, claimant }) {
  const claimants = installed();
  claimants.set(token, claimant);
  return () => claimants.delete(token);
}

module.exports = { claimWith };
