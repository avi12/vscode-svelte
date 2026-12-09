// The building block: a value that a page reads, and that an event member keeps fresh
import { createSubscriber } from "svelte/reactivity";

import { type ApiPort, getApiPort } from "./port.ts";

/** A reactive value: reading it inside an `$effect` or a template subscribes, and the last reader leaving unsubscribes. */
export interface EventValue<T> {
  /** The latest valid value, or the initial one before the first read lands. */
  readonly current: T;
  /** The last read failed, or answered a shape the guard refused; cleared by the next good read. */
  readonly error: unknown;
  /** True once a read has answered. */
  readonly loaded: boolean;
}

/** What `fromEvent` needs to read a value and keep it fresh. */
export interface FromEventOptions<T> {
  /** The event member that says the value changed. */
  event: string;
  /** What `current` holds before the first read lands, and while no port is installed. */
  initial: T;
  /** Checks an answer; a refused one is an error, never a value. */
  isValid: (value: unknown) => value is T;
  /** Overrides the installed port (`setApiPort`), for one store. */
  port?: ApiPort;
  /** Reads the value: gets the port, and the event's payload (undefined for the first read). */
  read: EventRead;
}

/** What `read` gets: the port, and the event's payload (undefined for the first read). */
export type EventRead = (request: { payload?: unknown; port: ApiPort }) => Promise<unknown> | unknown;

/**
 * A value read from the host once a reader exists, then again at each `event`. Lifetime is the readers': the event
 * listener is released when the component (the `$effect`) that read it goes, so a hot swapped component leaves none behind.
 * Reads that finish out of order never overwrite a newer one. Without a client it stays at `initial`, so it renders on
 * the server.
 */
export function fromEvent<T>(options: FromEventOptions<T>) {
  const { event, initial, isValid, read } = options;
  let value = initial;
  let error: unknown;
  let isLoaded = false;
  let latest = 0;

  const subscribeToChanges = createSubscriber(update => {
    const found = options.port ?? getApiPort();
    if (!found) {
      return undefined;
    }

    const port: ApiPort = found;

    let isActive = true;
    async function refresh(payload?: unknown) {
      latest += 1;
      const ticket = latest;
      try {
        const answer = await read({
          payload,
          port
        });
        const isStale = !isActive || ticket !== latest;
        if (isStale) {
          return;
        }

        if (isValid(answer)) {
          value = answer;
          error = undefined;
          isLoaded = true;
        } else {
          error = new TypeError(`Unexpected answer for ${event}`);
        }
      } catch (caught) {
        const isStale = !isActive || ticket !== latest;
        if (isStale) {
          return;
        }

        error = caught;
      }
      update();
    }

    const unsubscribe = port.subscribe({
      event,
      listener(payload) {
        void refresh(payload);
      }
    });
    void refresh();

    return () => {
      isActive = false;
      unsubscribe();
    };
  });

  return {
    get current() {
      subscribeToChanges();
      return value;
    },
    get error() {
      subscribeToChanges();
      return error;
    },
    get loaded() {
      subscribeToChanges();
      return isLoaded;
    }
  };
}
