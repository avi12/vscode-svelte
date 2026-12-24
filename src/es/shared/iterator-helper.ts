import type { Source } from "./iteration.ts";
import { closeAll } from "./iteration.ts";

/** What {@link createHelper} makes an iterator of. */
interface HelperParts {
  /** The values. What it must do when it is left early is in its own `finally`. */
  steps: Generator<unknown, void>;
  /** The iterators to close when `return` comes before the first `next`, when no line of `steps` has run. */
  sources: Iterable<Source>;
}

/**
 * An iterator as the engine's own helpers return: `Iterator.prototype.map` makes it, so it has their prototype, and
 * their `next` and `return` take it.
 */
export function createHelper({ steps, sources }: HelperParts) {
  let isStarted = false;
  const inner = {
    next() {
      isStarted = true;
      return steps.next();
    },
    return() {
      const wasStarted = isStarted;
      isStarted = true;
      const result = steps.return();
      if (!wasStarted) {
        closeAll({ sources });
      }

      return result;
    }
  };
  return Iterator.prototype.map.call(inner, value => value);
}
