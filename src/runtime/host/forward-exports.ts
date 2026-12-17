// Work in flight keeps running the code that started it, but what it calls in other modules should be what runs now,
// as with Vite's HMR: the old instance's exports are pointed at the new one's, member by member

/** A module's exports, which both engines keep as an object whose members are read at each use. */
type Exports = Record<PropertyKey, unknown>;

function isExports(value: unknown): value is Exports {
  return typeof value === "object" && value !== null;
}

/**
 * Points each member of `previous` at the member of `next` of the same name. A member `next` lacks keeps its old value,
 * and one that cannot be redefined stays as it was.
 * @example
 *   forwardExports({ previous: oldExports, next: newExports });
 */
export function forwardExports({ previous, next }: { previous: unknown; next: unknown }) {
  const isForwardable = isExports(previous) && isExports(next) && previous !== next;
  if (!isForwardable) {
    return;
  }

  for (const key of [...Object.getOwnPropertyNames(previous), ...Object.getOwnPropertySymbols(previous)]) {
    if (!(key in next)) {
      continue;
    }

    try {
      Object.defineProperty(previous, key, {
        configurable: true,
        enumerable: true,
        get: () => next[key]
      });
    } catch {
      // A frozen member stays what it was
    }
  }
}
