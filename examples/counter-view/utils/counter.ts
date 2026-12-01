import { EventEmitter } from "vscode";
import type { Event, Memento } from "vscode";

/** Where the count is kept: the workspace state outlives a host swap and a window reload alike. */
const COUNT_KEY = "count";

/** The authoritative count, which the page only displays. */
export interface Counter {
  readonly count: number;
  /** Fires with the new count after every change. */
  readonly onDidChange: Event<number>;
  add(step: number): void;
  reset(): void;
  dispose(): void;
}

/** A counter kept in `state`. */
export function createCounter(state: Memento) {
  const changed = new EventEmitter<number>();

  function read() {
    return state.get(COUNT_KEY, 0);
  }

  function write(count: number) {
    void state.update(COUNT_KEY, count);
    changed.fire(count);
  }

  return {
    get count() {
      return read();
    },
    onDidChange: changed.event,
    add: step => write(read() + step),
    reset: () => write(0),
    dispose: () => changed.dispose()
  } satisfies Counter;
}
