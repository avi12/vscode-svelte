// How modules imported side by side wait for a top-level `await`, as ES modules do: one that waits lets the next one
// start, and the module that imports them runs once all of them have. The server's code says when a module has its
// imports and whether its own code waits; code that says neither has each import waited for to its end

/** What the code of a module calls between its imports and what it does itself. */
export const READY_HELPER = "__vite_ssr_ready__";

/** Whether a module's code says when it has its imports, so that they may be waited for together. */
export function isTellingOfImports(source: string) {
  return source.includes(`${READY_HELPER}(`);
}

/**
 * The wait of one run of a module.
 *
 * @example
 * const waiting = createWaiting();
 * await waiting.start({ done: imported.done, isOnHold: imported.waiting.isOnHold });
 * await waiting.ready(false);
 */
export function createWaiting() {
  const { promise: isOnHold, resolve: hold } = Promise.withResolvers<void>();
  const pending: Promise<unknown>[] = [];
  return {
    /** Fulfilled once the module waits, or waits for one that does. */
    isOnHold,
    /** Waits for an imported module until the next import may start: it has run, or is on hold. */
    async start(imported: { done: Promise<unknown>; isOnHold: Promise<void> }) {
      let isDone = false;
      const done = imported.done.then(() => {
        isDone = true;
      });
      await Promise.race([done, imported.isOnHold]);

      if (!isDone) {
        pending.push(done);
        // Heard once every import has started: until then nothing else listens
        done.catch(() => {});
      }
    },
    /** What the module has to wait for before its own code runs; nothing when all that it imports has run. */
    ready(isAwaiting: boolean) {
      const isHeld = pending.length > 0;
      if (isHeld || isAwaiting) {
        // Its importers go on in a later microtask, so its own code has run to its first `await` by then
        hold();
      }

      return isHeld ? Promise.all(pending.splice(0)) : undefined;
    }
  };
}
