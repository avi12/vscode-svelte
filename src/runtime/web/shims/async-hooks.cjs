// @ts-check
// What the runtime asks of `async_hooks`, in a web worker, which has none. The scope holds for the synchronous part of
// what runs in it; the bridge has each `await` of a host module carry it on (`pauseScopes`, `resumeScopes`)
"use strict";

const STORAGES = Symbol.for("vscode-svelte.storages");

/**
 * Every storage, whose stores an `await` carries. Shared by each version of the runtime, since what one of them made
 * is handed to the next.
 * @type {Set<AsyncLocalStorage<any>>}
 */
const storages = (/** @type {any} */ (globalThis)[STORAGES] ??= new Set());

/** @template Store */
class AsyncLocalStorage {
  /** @type {Store | undefined} */
  #store;

  constructor() {
    storages.add(this);
  }

  getStore() {
    return this.#store;
  }

  /** @param {Store | undefined} store */
  enterWith(store) {
    this.#store = store;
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

/** The scopes of the code that runs now. */
function pauseScopes() {
  return [...storages].map(storage => /** @type {const} */ ([storage, storage.getStore()]));
}

/**
 * Puts the scopes back for the synchronous part that follows an `await`, and answers what it gave.
 * @template Value
 * @param {...any} given The scopes `pauseScopes` answered before the `await`, then its value
 * @returns {Value}
 */
function resumeScopes(...given) {
  const [scopes, value] = /** @type {[ReturnType<typeof pauseScopes>, Value]} */ (given);
  const before = pauseScopes();
  for (const [storage, store] of scopes) {
    storage.enterWith(store);
  }
  // Queued now, so it runs once the resumed code yields
  queueMicrotask(() => {
    for (const [storage, store] of before) {
      storage.enterWith(store);
    }
  });
  return value;
}

module.exports = {
  AsyncLocalStorage,
  pauseScopes,
  resumeScopes
};
