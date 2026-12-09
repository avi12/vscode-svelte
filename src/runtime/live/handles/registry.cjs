// @ts-check
// What a built extension loses when it restarts and no `subscriptions` holds: the timers and context keys of each
// generation, which end when it is swapped out. What a module made while it was first evaluated belongs to
// that version of the module instead, as an unchanged module is not evaluated again
"use strict";
const { AsyncLocalStorage } = require("node:async_hooks");
const { advance, Phase, phaseOf } = require("../disposables.cjs");
const { currentOwner, onHandBack } = require("../invocations.cjs");

/** The owner of what a kept object starts, which no swap ends: only the extension's own end does. */
const LASTING = Object.freeze({
  key: "lasting",
  file: "lasting"
});
/** How long what a handle holds lasts: until its generation is swapped out, or until the operation that made it settles. */
const Lifetime = Object.freeze(
  /** @type {const} */ ({
    GENERATION: "generation",
    OPERATION: "operation"
  })
);
/** @typedef {typeof Lifetime[keyof typeof Lifetime]} LifetimeName */
/** The command by which an extension sets a context key. */
const SET_CONTEXT = "setContext";

/**
 * @typedef {{ key: string, file: string, isEnded?: boolean, lifetime?: LifetimeName }} OwningModule One version of one module, and its file, or
 *   another owner that ends apart from any generation, such as a custom document
 */
/** @typedef {import("../../relay/generation-clock.cjs").Tag} Tag */
/** @typedef {Tag & { module: OwningModule | undefined, cancel: () => unknown, phase?: import("../disposables.cjs").PhaseName }} Owned */
/** @typedef {ReturnType<typeof createHandles>} Handles */

/**
 * @param {object} parts
 * @param {import("../../swap/kernel.cjs").Store} parts.store
 * @param {import("../../relay/generation-clock.cjs").GenerationClock} parts.clock
 * @param {() => string | undefined} parts.currentScope
 * @param {(key: string) => unknown} parts.resetContext
 * @param {() => boolean} [parts.isEntered] Whether the running code was entered as an entrypoint's
 */
function createHandles({ store, clock, currentScope, resetContext, isEntered = () => false }) {
  const state = store.state({
    name: "handles",
    create: () => ({
      owned: /** @type {Map<unknown, Owned>} */ (new Map()),
      /** The context keys set, and by which generation. */
      contexts: /** @type {Map<string, Tag>} */ (new Map()),
      /** The latest generation of each entrypoint whose handles were ended. */
      released: /** @type {Map<string | undefined, number>} */ (new Map())
    })
  });
  const { owned, contexts, released } = state;
  const { keeping } = store.state({
    name: "handles.keeping",
    create: () => ({ keeping: /** @type {AsyncLocalStorage<OwningModule>} */ (new AsyncLocalStorage()) })
  });

  /** @param {Tag} tag */
  function isReleased({ scope, generation }) {
    const last = released.get(scope);
    return last !== undefined && generation <= last;
  }

  /** @param {(entry: Owned) => boolean} isEnded */
  function cancelWhere(isEnded) {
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
   * @param {OwningModule} owner
   */
  function handBack(owner) {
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

  /** @param {OwningModule | undefined} owner */
  function lifetimeOf(owner) {
    return owner?.lifetime === Lifetime.OPERATION ? Lifetime.OPERATION : Lifetime.GENERATION;
  }

  return store.escape({
    prefix: "handles",
    functions: {
      /** Whether the code that runs now is known to be the extension's, without a look at the stack. */
      isEntered: () => keeping.getStore() !== undefined || isEntered(),
      /**
       * Takes a handle just made; one made by a generation already swapped out is ended at once.
       * @param {{ handle: unknown, cancel: () => unknown, module?: OwningModule | undefined }} parts
       */
      own(
        /** @type {{ handle: unknown, cancel: () => unknown, module?: OwningModule | undefined }} */ {
          handle,
          cancel,
          module
        }
      ) {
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
      lasting(/** @type {() => unknown} */ task) {
        return keeping.run(LASTING, task);
      },
      /** Runs `task` as `owner`'s: what it starts, then or later, ends with `endOwner`, not with a generation. */
      keep(/** @type {{ owner: OwningModule, task: () => unknown }} */ { owner, task }) {
        return keeping.run(owner, task);
      },
      /** Ends what the owner's tasks started, and whatever they still start. */
      endOwner(/** @type {OwningModule} */ owner) {
        owner.isEnded = true;
        cancelWhere(entry => entry.module === owner);
      },
      /** The lifetime of what an owner holds: an operation's outlasts a swap, anything else's ends with it. */
      lifetimeOf,
      /** How many live handles the owner holds. */
      countOwned(/** @type {OwningModule} */ owner) {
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
      forget(/** @type {unknown} */ handle) {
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
      noteCommand(/** @type {unknown[]} */ [command, key]) {
        const isContextKey = command === SET_CONTEXT && typeof key === "string";
        if (isContextKey) {
          contexts.set(String(key), clock.tagFor(currentScope()));
        }
      },
      /** Ends what the entrypoint's generations up to this one made. */
      release(/** @type {Tag} */ { scope, generation }) {
        released.set(scope, generation);
        cancelWhere(entry => !entry.module && entry.scope === scope && entry.generation <= generation);
      },
      /** A newer version of the module ran, or this one never will. */
      releaseModule(/** @type {string} */ key) {
        cancelWhere(entry => entry.module?.key === key);
      },
      /** The file is no entrypoint any more. */
      releaseFile(/** @type {string} */ file) {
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

module.exports = {
  Lifetime,
  SET_CONTEXT,
  createHandles
};
