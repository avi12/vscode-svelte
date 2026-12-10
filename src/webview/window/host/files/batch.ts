// Events that arrive in a burst, taken together: a save or an install writes a file several times

/** How long events are gathered before they are passed on. */
export const BATCH_MILLISECONDS = 50;

/**
 * Gathers keyed events, each key once, and passes them on in the order they first came when no more arrived for
 * `BATCH_MILLISECONDS`.
 */
export function createBatcher<T>({ flush }: { flush(events: T[]): void }) {
  const pending = new Map<string, T>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  function send() {
    timer = undefined;
    const events = [...pending.values()];
    pending.clear();
    flush(events);
  }

  return {
    add({ key, event }: { key: string; event: T }) {
      pending.set(key, event);
      clearTimeout(timer);
      timer = setTimeout(send, BATCH_MILLISECONDS);
    },
    /** Drops what was not passed on. */
    dispose() {
      clearTimeout(timer);
      pending.clear();
    }
  };
}
