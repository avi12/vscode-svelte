// What a built extension loses when it restarts and no `subscriptions` holds: the timers and context keys of each
// generation, which end when it is swapped out. What a module made while it was first evaluated belongs to
// that version of the module instead, as an unchanged module is not evaluated again

import { AsyncLocalStorage } from "node:async_hooks";

import { advance, Phase, phaseOf } from "#runtime/live/generation/disposables.ts";
import type { PhaseName } from "#runtime/live/generation/disposables.ts";
import { currentOwner, onHandBack } from "#runtime/live/operations/invocations.ts";
import type { Tag } from "#runtime/relay/generation-clock.ts";
import type { GenerationClock } from "#runtime/relay/generation-clock.ts";
import type { Store } from "#runtime/swap/kernel.ts";

declare module "#runtime/swap/kept-states.ts" {
  interface KeptStates {
    handles: {
      owned: Map<unknown, Owned>;
      contexts: Map<string, Tag>;
      released: Map<string | undefined, number>;
    };
    "handles.keeping": { keeping: AsyncLocalStorage<OwningModule> };
  }
}

/** The owner of what a kept object starts, which no swap ends: only the extension's own end does. */
const LASTING = Object.freeze({
  key: "lasting",
  file: "lasting"
});
/** How long what a handle holds lasts: until its generation is swapped out, or until the operation that made it settles. */
export const Lifetime = Object.freeze({
  GENERATION: "generation",
  OPERATION: "operation"
} as const);
type LifetimeName = (typeof Lifetime)[keyof typeof Lifetime];
/** The command by which an extension sets a context key. */
export const SET_CONTEXT = "setContext";

/**
 * One version of one module, and its file, or
 *   another owner that ends apart from any generation, such as a custom document
 */
export interface OwningModule {
  key: string;
  file: string;
  isEnded?: boolean;
  lifetime?: LifetimeName;
}

type Owned = Tag & {
  module: OwningModule | undefined;
  cancel: () => unknown;
  phase?: PhaseName;
};
/** What `createHandles` makes. */
export type Handles = ReturnType<typeof createHandles>;

/** Notes what each generation holds, and ends it when the generation is swapped out. */
export function createHandles({
  store,
  clock,
  currentScope,
  resetContext,
  isEntered = () => false
}: {
  store: Store;
  clock: GenerationClock;
  currentScope: () => string | undefined;
  resetContext: (key: string) => unknown;
  /** Whether the running code was entered as an entrypoint's */
  isEntered?: () => boolean;
}) {
  const state = store.state({
    name: "handles",
    create: () => ({
      owned: new Map<unknown, Owned>(),
      /** The context keys set, and by which generation. */
      contexts: new Map<string, Tag>(),
      /** The latest generation of each entrypoint whose handles were ended. */
      released: new Map<string | undefined, number>()
    })
  });
  const { owned, contexts, released } = state;
  const { keeping } = store.state({
    name: "handles.keeping",
    create: () => ({ keeping: new AsyncLocalStorage<OwningModule>() })
  });

  function isReleased({ scope, generation }: Tag) {
    const last = released.get(scope);
    return last !== undefined && generation <= last;
  }

  function cancelWhere(isEnded: (entry: Owned) => boolean) {
    for (const [handle, entry] of owned) {
      // One already being cancelled, as a cancel that ends more handles reaches it again, is left to finish
      const isCancellable = phaseOf(entry) === Phase.LIVE && isEnded(entry);
      if (isCancellable) {
        advance({
          handle: entry,
          to: Phase.DISPOSING
        });
        owned.delete(handle);
        try {
          entry.cancel();
        } finally {
          advance({
            handle: entry,
            to: Phase.DISPOSED
          });
        }
      }
    }
  }

  /**
   * An invocation settled: what it held stays with its generation while that is current, and ends when it was swapped out.
   */
  function handBack(owner: OwningModule) {
    for (const entry of owned.values()) {
      const isKept = entry.module === owner && !isReleased(entry);
      if (isKept) {
        entry.module = undefined;
      }
    }

    owner.isEnded = true;
    cancelWhere(entry => entry.module === owner);
  }

  const stopHandBack = onHandBack(handBack);

  function resetContexts() {
    for (const [key, tag] of contexts) {
      if (isReleased(tag)) {
        contexts.delete(key);
        resetContext(key);
      }
    }
  }

  function lifetimeOf(owner: OwningModule | undefined) {
    return owner?.lifetime === Lifetime.OPERATION ? Lifetime.OPERATION : Lifetime.GENERATION;
  }

  return store.escape({
    prefix: "handles",
    functions: {
      /** Whether the code that runs now is known to be the extension's, without a look at the stack. */
      isEntered: () => keeping.getStore() !== undefined || isEntered(),
      /** Takes a handle just made; one made by a generation already swapped out is ended at once. */
      own({ handle, cancel, module }: { handle: unknown; cancel: () => unknown; module?: OwningModule | undefined }) {
        const tag = clock.tagFor(currentScope());
        const owner = module ?? keeping.getStore() ?? currentOwner();
        const isTooLate = owner ? owner.isEnded : isReleased(tag);
        if (isTooLate) {
          cancel();
          return;
        }

        owned.set(handle, {
          ...tag,
          module: owner,
          cancel,
          phase: Phase.LIVE
        });
      },
      /**
       * Runs `task`, a method of an object that stays over swaps, such as an open terminal's pseudoterminal: what it
       * starts, then or later, stays with that object, which ends it itself.
       */
      lasting<Result>(task: () => Result) {
        return keeping.run(LASTING, task);
      },
      /** Runs `task` as `owner`'s: what it starts, then or later, ends with `endOwner`, not with a generation. */
      keep<Result>({ owner, task }: { owner: OwningModule; task: () => Result }) {
        return keeping.run(owner, task);
      },
      /** Ends what the owner's tasks started, and whatever they still start. */
      endOwner(owner: OwningModule) {
        owner.isEnded = true;
        cancelWhere(entry => entry.module === owner);
      },
      /** The lifetime of what an owner holds: an operation's outlasts a swap, anything else's ends with it. */
      lifetimeOf,
      /** How many live handles the owner holds. */
      countOwned(owner: OwningModule) {
        let count = 0;
        for (const entry of owned.values()) {
          const isHeld = entry.module === owner && phaseOf(entry) === Phase.LIVE;
          if (isHeld) {
            count += 1;
          }
        }
        return count;
      },
      /** The handle ended by itself. */
      forget(handle: unknown) {
        const entry = owned.get(handle);
        if (entry) {
          advance({
            handle: entry,
            to: Phase.DISPOSED
          });
        }

        owned.delete(handle);
      },
      /** Notes whose a context key is now, for a call of `executeCommand`. */
      noteCommand([command, key]: unknown[]) {
        const isContextKey = command === SET_CONTEXT && typeof key === "string";
        if (isContextKey) {
          contexts.set(String(key), clock.tagFor(currentScope()));
        }
      },
      /** Ends what the entrypoint's generations up to this one made. */
      release({ scope, generation }: Tag) {
        released.set(scope, generation);
        cancelWhere(entry => !entry.module && entry.scope === scope && entry.generation <= generation);
      },
      /** A newer version of the module ran, or this one never will. */
      releaseModule(key: string) {
        cancelWhere(entry => entry.module?.key === key);
      },
      /** The file is no entrypoint any more. */
      releaseFile(file: string) {
        cancelWhere(entry => entry.module?.file === file);
      },
      /** Resets the keys no later generation set again, once the next one has activated. */
      resetContexts,
      dispose() {
        stopHandBack();
        cancelWhere(() => true);
        for (const key of contexts.keys()) {
          resetContext(key);
        }
        contexts.clear();
      }
    }
  });
}
