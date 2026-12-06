// @ts-check
// Which generation of an entrypoint the running code belongs to. Code of a retired generation still runs its
// pending continuations, so a request is tagged with the generation that asks, not with the latest one
"use strict";
const { AsyncLocalStorage } = require("node:async_hooks");
const { createStore } = require("../swap/kernel.cjs");

/** The generation of code that belongs to none: it never takes over a request, and is never retired. */
const NO_GENERATION = 0;

/**
 * @typedef {object} Tag
 * @property {string | undefined} scope The entrypoint.
 * @property {number} generation Greater for a later one.
 */
/** @typedef {ReturnType<typeof createGenerationClock>} GenerationClock */

/** @param {import("../swap/kernel.cjs").Store} [store] */
function createGenerationClock(store = createStore()) {
  const state = store.state({
    name: "clock",
    create: () => ({
      storage: /** @type {AsyncLocalStorage<Tag>} */ (new AsyncLocalStorage()),
      /** The oldest generation of each entrypoint that is not retired. */
      floors: /** @type {Map<string | undefined, number>} */ (new Map()),
      count: NO_GENERATION
    })
  });
  const { storage, floors } = state;
  /** @param {string | undefined} scope */
  function floorOf(scope) {
    return floors.get(scope) ?? NO_GENERATION;
  }

  /**
   * Runs `task`, and all it later continues with, as the code of `tag`.
   * @template T
   * @param {{ tag: Tag, task: () => T }} parts
   */
  function run({ tag, task }) {
    return storage.run(tag, task);
  }

  return store.escape({
    prefix: "clock",
    functions: {
      next() {
        state.count += 1;
        return state.count;
      },
      run,
      /**
       * The tag of the code that runs now for the entrypoint `scope`: outside its own async context, as in a callback
       * VS Code calls, that is the running generation.
       * @param {string | undefined} scope
       * @returns {Tag}
       */
      tagFor(/** @type {string | undefined} */ scope) {
        const stored = storage.getStore();
        return {
          scope,
          generation: stored && stored.scope === scope ? stored.generation : floorOf(scope)
        };
      },
      /** Retires every generation of the entrypoint before this one. @param {Tag} tag */
      retire({ scope, generation }) {
        floors.set(scope, generation);
      },
      /** @param {Tag} tag */
      isRetired: ({ scope, generation }) => generation < floorOf(scope)
    }
  });
}

module.exports = {
  NO_GENERATION,
  createGenerationClock
};
