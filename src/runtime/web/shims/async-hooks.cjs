// @ts-check
// What the runtime asks of `async_hooks`, in a web worker, which has none. The scope holds for exactly the synchronous
// part of what runs in it, and nothing is carried over an `await`: what registers later is attributed by its stack
// (`createOwnerLookup`), and each callback given to VS Code is bound to its entrypoint where it is given
"use strict";

/** @template Store */
class AsyncLocalStorage {
  /** @type {Store | undefined} */
  #store;

  getStore() {
    return this.#store;
  }

  /**
   * `AsyncLocalStorage.run`, whose positional parameters the runtime calls.
   * @template Result
   * @param {...any} given The store, then the task
   * @returns {Result}
   */
  run(...[store, task]) {
    const previous = this.#store;
    this.#store = store;
    try {
      return task();
    } finally {
      this.#store = previous;
    }
  }
}

module.exports = { AsyncLocalStorage };
