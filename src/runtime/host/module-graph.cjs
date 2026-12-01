// @ts-check
// Questions about the modules the runner evaluated: what an edit made stale, and which entrypoint a module serves
"use strict";
const path = require("node:path");

/** @typedef {import("vite/module-runner").EvaluatedModules} EvaluatedModules */
/** @typedef {import("vite/module-runner").EvaluatedModuleNode} EvaluatedModuleNode */
/** @typedef {import("../entrypoints/discover.cjs").HostEntrypoint} HostEntrypoint */

/** How many frames of a stack are searched for a module of the extension. */
const STACK_FRAMES = 40;

/**
 * The modules named by `ids` that the runner evaluated, plus everything that imports them, transitively: the only
 * modules whose instances go stale. Everything else keeps its instance and its state.
 * @param {{ evaluatedModules: EvaluatedModules, ids: string[] }} parts
 * @returns {Set<EvaluatedModuleNode>}
 */
function collectStaleModules({ evaluatedModules, ids }) {
  /** @type {Set<EvaluatedModuleNode>} */
  const staleModules = new Set();
  const pending = [...ids];
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    const module = evaluatedModules.getModuleById(id);
    if (!module || staleModules.has(module)) {
      continue;
    }

    staleModules.add(module);
    pending.push(...module.importers);
  }
  return staleModules;
}

/**
 * Tells which entrypoint the running code serves, for a registration made outside any entrypoint's async context,
 * such as from a provider method VS Code calls: the nearest module on the stack that only one entrypoint imports.
 * @param {{ evaluatedModules: EvaluatedModules, discover: () => HostEntrypoint[] }} parts
 * @returns {() => string | undefined}
 */
function createOwnerLookup({ evaluatedModules, discover }) {
  return () => {
    const modules = [...evaluatedModules.idToModuleMap.values()];
    for (const frame of stackFrames()) {
      const module = modules.find(({ file }) => frame.includes(`${file}:`));
      if (!module) {
        continue;
      }

      const importers = collectStaleModules({
        evaluatedModules,
        ids: [module.id]
      });
      const files = new Set([...importers].map(({ file }) => path.resolve(file)));
      const owners = discover().filter(({ file }) => files.has(file));
      if (owners.length === 1) {
        return owners[0]?.name;
      }
    }
    return undefined;
  };
}

function stackFrames() {
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = STACK_FRAMES;
  const { stack = "" } = new Error("Where the call comes from");
  Error.stackTraceLimit = limit;
  return stack.split("\n");
}

module.exports = {
  collectStaleModules,
  createOwnerLookup
};
