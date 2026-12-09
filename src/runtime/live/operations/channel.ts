// The channel an operation reports through. The session's registry and the one of a built extension both make it here

/** A channel an operation reports through, which new code may read. */
export interface Channel<Value> {
  /** Hands a value to every listener, and keeps it as the latest. */
  send(value: Value): void;
  /** The last value sent. */
  latest(): Value | undefined;
  /** Returns what stops listening. */
  listen(listener: (value: Value) => void): () => unknown;
}

/** Makes a channel with no value yet. Values pass untyped by default; a reader guards what it takes. */
export function createChannel<Value = unknown>() {
  const listeners = new Set<(value: Value) => void>();
  let last: { value: Value } | undefined;
  const channel: Channel<Value> = {
    send(value) {
      last = { value };
      for (const listener of listeners) {
        listener(value);
      }
    },
    latest: () => last?.value,
    listen(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
  return channel;
}
