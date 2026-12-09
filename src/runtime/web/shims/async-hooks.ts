// What the runtime asks of `async_hooks`, in a web worker, which has none. The scope holds for the synchronous part of
// what runs in it; the bridge has each `await` of a host module carry it on (`pauseScopes`, `resumeScopes`)

const STORAGES = Symbol.for("vscode-svelte.storages");

/**
 * Every storage, whose stores an `await` carries. Shared by each version of the runtime, since what one of them made
 * is handed to the next.
 */
const storages: Set<AsyncLocalStorage<unknown>> = ((globalThis as any)[STORAGES] ??= new Set());

/**
 *
 */
export class AsyncLocalStorage<Store> {
  #store: Store | undefined;

  constructor() {
    storages.add(this);
  }

  getStore() {
    return this.#store;
  }

  enterWith(store: Store | undefined) {
    this.#store = store;
  }

  /**
   * `AsyncLocalStorage.run`, whose positional parameters the runtime calls.
   * @param given - The store, then the task
   */
  run<Result>(...[store, task]: [store: Store | undefined, task: () => Result]): Result {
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
export function pauseScopes() {
  return [...storages].map(storage => [storage, storage.getStore()] as const);
}

/**
 * Puts the scopes back for the synchronous part that follows an `await`, and answers what it gave.
 * @param given - The scopes `pauseScopes` answered before the `await`, then its value
 */
export function resumeScopes<Value>(...given: any[]): Value {
  const [scopes, value] = given as [ReturnType<typeof pauseScopes>, Value];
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
