// @ts-check
// What a graph's modules reach their tracked timers and builtins by, and which version of a module owns what it made
// while it was first evaluated
"use strict";
const { claimWith } = require("./process-handles.cjs");
const { createStackOwner } = require("./stack-owner.cjs");
const { createTrackedBuiltins } = require("./tracked-builtins.cjs");

/** The global by which each graph's modules reach their timers and builtins. */
const HANDLE_REGISTRY = "vscodeHotHandles";
/** The URL scheme of the modules that stand for the tracked builtins, followed by the token and the builtin's name. */
const BUILTIN_SCHEME = "vscode-hot-node:";
const NODE_PREFIX = /^node:/u;

/** @typedef {ReturnType<typeof createTrackedBuiltins>} Tracked */
/** @typedef {{ id: string, url: string }} Version */

/** The tracked functions of the graphs in this process, by token. @returns {Map<string, any>} */
function registries() {
  const shared = Object(globalThis);
  shared[HANDLE_REGISTRY] ??= new Map();
  return shared[HANDLE_REGISTRY];
}

/**
 * @param {object} parts
 * @param {import("../../../live/handles/registry.cjs").Handles} parts.handles
 * @param {string} parts.token
 * @param {((file: string) => boolean) | undefined} [parts.isDependency]
 * @param {typeof fetch | undefined} [parts.fetch] The graph's own, for `globalThis.fetch` called by its code.
 */
function handleRegistry({ handles, token, isDependency, fetch: ownFetch }) {
  const { timersFor, modules } = createTrackedBuiltins(handles);
  const reach = `globalThis.${HANDLE_REGISTRY}.get(${JSON.stringify(token)})`;
  const scheme = `${BUILTIN_SCHEME}${token}:`;
  /** The versions that have run through once. @type {Set<string>} */
  const evaluated = new Set();
  /** The version of each module that ran last. @type {Map<string, string>} */
  const current = new Map();
  /** The file of each version that asked for timers. @type {Map<string, string>} */
  const files = new Map();

  const stackOwner = createStackOwner({
    handles,
    isDependency,
    fetch: ownFetch
  });
  const unclaim = claimWith({
    token,
    claimant: stackOwner.claim
  });
  registries().set(token, {
    modules,
    timersOf(/** @type {string} */ url) {
      const file = files.get(url) ?? url;
      return timersFor(() =>
        evaluated.has(url)
          ? undefined
          : {
              key: url,
              file
            }
      );
    }
  });

  return {
    /** A version not evaluated yet: what it makes while it is, is its own. */
    added: stackOwner.added,
    /** The expression that answers a version's timer functions. @param {{ url: string, file: string }} module */
    timersOf({ url, file }) {
      files.set(url, file);
      return `${reach}.timersOf(${JSON.stringify(url)})`;
    },
    /** The URL of the module that stands for a tracked builtin; nothing for any other specifier. */
    resolve(/** @type {string} */ specifier) {
      const name = specifier.replace(NODE_PREFIX, "");
      return modules.has(name) ? `${scheme}${name}` : undefined;
    },
    /** What the module at the URL stands for; nothing when it is no such module. */
    standInOf(/** @type {string} */ url) {
      if (!url.startsWith(scheme)) {
        return undefined;
      }

      const name = url.slice(scheme.length);
      return {
        expression: `${reach}.modules.get(${JSON.stringify(name)})`,
        value: modules.get(name)
      };
    },
    /** A version is part of an import that succeeded, so what the one before it made on its own ends. */
    ran(/** @type {Version} */ { id, url }) {
      evaluated.add(url);
      stackOwner.settled(url);
      const previous = current.get(id);
      current.set(id, url);

      if (previous !== undefined && previous !== url) {
        handles.releaseModule(previous);
      }
    },
    /** A version that will never run through. */
    dropped(/** @type {Version} */ { url }) {
      stackOwner.settled(url);
      handles.releaseModule(url);
    },
    close() {
      unclaim();
      registries().delete(token);
      for (const url of current.values()) {
        handles.releaseModule(url);
      }
    }
  };
}

module.exports = { handleRegistry };
