// Which generation of an entrypoint the running code belongs to. Code of a retired generation still runs its
// pending continuations, so a request is tagged with the generation that asks, not with the latest one

import { AsyncLocalStorage } from "node:async_hooks";

import { createStore } from "#runtime/swap/kernel.ts";
import type { Store } from "#runtime/swap/kernel.ts";

declare module "#runtime/swap/kept-states.ts" {
  interface KeptStates {
    clock: {
      storage: AsyncLocalStorage<Tag>;
      /** The oldest generation of each entrypoint that is not retired. */
      floors: Map<string | undefined, number>;
      count: number;
    };
  }
}

/** The generation of code that belongs to none: it never takes over a request, and is never retired. */
export const NO_GENERATION = 0;

/** The module and generation that made a request. */
export interface Tag {
  /** The entrypoint. */
  scope: string | undefined;
  /** Greater for a later one. */
  generation: number;
}
/** The clock that `createGenerationClock` makes. */
export type GenerationClock = ReturnType<typeof createGenerationClock>;

/** Tells which generation of a module the running code belongs to. */
export function createGenerationClock(store: Store = createStore()) {
  const state = store.state({
    name: "clock",
    create: () => ({
      storage: new AsyncLocalStorage<Tag>(),
      /** The oldest generation of each entrypoint that is not retired. */
      floors: new Map<string | undefined, number>(),
      count: NO_GENERATION
    })
  });
  const { storage, floors } = state;

  function floorOf(scope: string | undefined) {
    return floors.get(scope) ?? NO_GENERATION;
  }

  /** Runs `task`, and all it later continues with, as the code of `tag`. */
  function run<T>({ tag, task }: { tag: Tag; task: () => T }) {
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
       */
      tagFor(scope: string | undefined) {
        const stored = storage.getStore();
        return {
          scope,
          generation: stored && stored.scope === scope ? stored.generation : floorOf(scope)
        };
      },
      /** Retires every generation of the entrypoint before this one. */
      retire({ scope, generation }: Tag) {
        floors.set(scope, generation);
      },
      isRetired: ({ scope, generation }: Tag) => generation < floorOf(scope)
    }
  });
}
