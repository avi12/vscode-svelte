// `events` for a web worker, which has none: Node's `EventEmitter` for what an extension uses. Answers an extension's
// `import "events"` in a web bundle

// A method's type, whose parameters TypeScript compares both ways: a listener typed for what its event carries fits
interface ListenerShape {
  listener(...args: unknown[]): unknown;
}
type Listener = ListenerShape["listener"];
type EventKey = string | symbol;

const DEFAULT_MAX_LISTENERS = 10;

interface Registered {
  listener: Listener;
  isOnce: boolean;
}

/** Node's `EventEmitter`: listeners by event, in the order added, `error` thrown when nobody listens. */
export class EventEmitter {
  static defaultMaxListeners = DEFAULT_MAX_LISTENERS;
  static EventEmitter = EventEmitter;
  private readonly registered = new Map<EventKey, Registered[]>();
  private maxListeners = EventEmitter.defaultMaxListeners;

  /** Adds a listener, announcing it to `newListener` first. */
  on(event: EventKey, listener: Listener) {
    return this.add({
      event,
      listener,
      isOnce: false,
      isFirst: false
    });
  }

  addListener(event: EventKey, listener: Listener) {
    return this.on(event, listener);
  }

  /** Adds a listener that runs once. */
  once(event: EventKey, listener: Listener) {
    return this.add({
      event,
      listener,
      isOnce: true,
      isFirst: false
    });
  }

  prependListener(event: EventKey, listener: Listener) {
    return this.add({
      event,
      listener,
      isOnce: false,
      isFirst: true
    });
  }

  prependOnceListener(event: EventKey, listener: Listener) {
    return this.add({
      event,
      listener,
      isOnce: true,
      isFirst: true
    });
  }

  /** Removes the most recently added copy of a listener. */
  off(event: EventKey, listener: Listener) {
    const list = this.registered.get(event);
    const index = list?.findLastIndex(entry => entry.listener === listener) ?? -1;
    const isListening = list !== undefined && index !== -1;
    if (!isListening) {
      return this;
    }

    list.splice(index, 1);

    if (list.length === 0) {
      this.registered.delete(event);
    }

    if (this.registered.has("removeListener")) {
      this.emit("removeListener", event, listener);
    }

    return this;
  }

  removeListener(event: EventKey, listener: Listener) {
    return this.off(event, listener);
  }

  /** Removes every listener of an event, or of all. */
  removeAllListeners(event?: EventKey) {
    if (event === undefined) {
      this.registered.clear();
    } else {
      this.registered.delete(event);
    }

    return this;
  }

  /** Runs the listeners of an event with the arguments; whether there were any. */
  emit(event: EventKey, ...args: unknown[]) {
    const list = this.registered.get(event);
    if (list === undefined || list.length === 0) {
      if (event === "error") {
        throw args[0] instanceof Error ? args[0] : new Error(`Unhandled error. (${String(args[0])})`);
      }

      return false;
    }

    for (const entry of list.slice()) {
      if (entry.isOnce) {
        this.off(event, entry.listener);
      }

      entry.listener.apply(this, args);
    }

    return true;
  }

  /** The listeners of an event, a once-listener as the function given. */
  listeners(event: EventKey) {
    return (this.registered.get(event) ?? []).map(entry => entry.listener);
  }

  rawListeners(event: EventKey) {
    return this.listeners(event);
  }

  listenerCount(event: EventKey) {
    return this.registered.get(event)?.length ?? 0;
  }

  eventNames() {
    return [...this.registered.keys()];
  }

  setMaxListeners(count: number) {
    this.maxListeners = count;
    return this;
  }

  getMaxListeners() {
    return this.maxListeners;
  }

  private add({
    event,
    listener,
    isOnce,
    isFirst
  }: {
    event: EventKey;
    listener: Listener;
    isOnce: boolean;
    isFirst: boolean;
  }) {
    if (this.registered.has("newListener")) {
      this.emit("newListener", event, listener);
    }

    const list = this.registered.get(event) ?? [];
    const entry = {
      listener,
      isOnce
    };
    if (isFirst) {
      list.unshift(entry);
    } else {
      list.push(entry);
    }

    this.registered.set(event, list);
    return this;
  }
}

/** A promise of the arguments of an event's next emit; rejects on `error` unless that is the event. */
export function once(emitter: EventEmitter, event: EventKey) {
  return new Promise<unknown[]>((resolve, reject) => {
    function onError(error: unknown) {
      emitter.off(event, onEvent);
      reject(error instanceof Error ? error : new Error(String(error)));
    }

    function onEvent(...args: unknown[]) {
      emitter.off("error", onError);
      resolve(args);
    }

    emitter.once(event, onEvent);

    if (event !== "error") {
      emitter.once("error", onError);
    }
  });
}

export default EventEmitter;
