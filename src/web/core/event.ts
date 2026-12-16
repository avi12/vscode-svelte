// Chrome's `chrome.events.Event`, and the generation that owns its listeners
import { subscribe } from "./channel.ts";
import type { Channel } from "./channel.ts";

/** What one generation of the code has to undo; run by its `context.subscriptions`. */
export type Disposal = Set<() => void>;

/** Starts producing events, answering what stops it; `isDisposal` says the generation is ending. */
export type EventSource<Args extends unknown[]> = (emit: (...args: Args) => void) => (isDisposal: boolean) => void;

/** What an extension calls of an event, as `chrome.events.Event` names it. */
interface ChromeEventListening<Args extends unknown[]> {
  addListener(listener: (...args: Args) => void): void;
  removeListener(listener: (...args: Args) => void): void;
  hasListener(listener: (...args: Args) => void): boolean;
  hasListeners(): boolean;
}

/** Listeners are added and removed; the source runs only while there is one, and ends with the generation. */
export class ChromeEvent<Args extends unknown[]> implements ChromeEventListening<Args> {
  protected readonly listeners = new Set<(...args: Args) => void>();
  private readonly source: EventSource<Args> | undefined;
  private stop: ((isDisposal: boolean) => void) | undefined;
  private isOver = false;

  constructor({ disposal, source }: { disposal: Disposal; source?: EventSource<Args> }) {
    this.source = source;
    disposal.add(() => {
      this.isOver = true;
      this.stop?.(true);
      this.stop = undefined;
      this.listeners.clear();
    });
  }

  addListener(listener: (...args: Args) => void) {
    // Code of an ended generation that is still running must not listen again
    if (this.isOver) {
      return;
    }

    this.listeners.add(listener);
    this.stop ??= this.source?.((...args) => this.dispatch(...args));
  }

  removeListener(listener: (...args: Args) => void) {
    this.listeners.delete(listener);

    if (this.listeners.size === 0) {
      this.stop?.(false);
      this.stop = undefined;
    }
  }

  hasListener(listener: (...args: Args) => void) {
    return this.listeners.has(listener);
  }

  hasListeners() {
    return this.listeners.size > 0;
  }

  /**
   * Runs the listeners and waits for those that return a promise; one that throws or rejects is logged.
   * @example
   *   await event.dispatchAndWait();
   */
  // Positional, as a listener's own parameters are
  async dispatchAndWait(...args: Args) {
    const running = Array.from(this.listeners, async listener => listener(...args));
    for (const outcome of await Promise.allSettled(running)) {
      if (outcome.status === "rejected") {
        console.error("An event listener threw", outcome.reason);
      }
    }
  }

  /** One listener that throws is logged and does not stop the others. */
  // Positional, as a listener's own parameters are
  dispatch(...args: Args) {
    for (const listener of Array.from(this.listeners)) {
      try {
        listener(...args);
      } catch (error) {
        console.error("An event listener threw", error);
      }
    }
  }
}

/** An event fed by a channel that outlives hot swaps. */
export function channelEvent<Args extends unknown[]>({
  disposal,
  channel
}: {
  disposal: Disposal;
  channel: Channel<Args>;
}) {
  return new ChromeEvent<Args>({
    disposal,
    source: listener =>
      subscribe({
        channel,
        listener
      })
  });
}
