// `getOrInsert` and `getOrInsertComputed` of Map and WeakMap (ES2026)
import { define } from "#es/shared/define.ts";
import { apply, construct } from "#es/shared/reflect.ts";
import type { Callable } from "#es/shared/values.ts";
import { requireFunction } from "#es/shared/values.ts";

/** What differs between the two collections. */
interface Collection {
  /** The engine's own methods, read once: a subclass may have others. */
  methods: {
    get: Callable;
    has: Callable;
    set: Callable;
  };
  /** The key as the collection keeps it; refuses one that it cannot hold. */
  toKey(key: unknown): unknown;
}

function upsertMembers({ methods: { get, has, set }, toKey }: Collection) {
  return {
    getOrInsert(key: unknown, value: unknown) {
      const isPresent: unknown = apply(has, this, [key]);
      if (isPresent) {
        return apply(get, this, [key]);
      }

      apply(set, this, [key, value]);
      return value;
    },
    getOrInsertComputed(key: unknown, callback: (key: unknown) => unknown) {
      const isPresent: unknown = apply(has, this, [key]);
      requireFunction(callback);

      if (isPresent) {
        return apply(get, this, [key]);
      }

      const kept = toKey(key);
      const value = callback(kept);
      apply(set, this, [kept, value]);
      return value;
    }
  };
}

/** Adds them where the engine lacks them. */
export function install() {
  define({
    target: Map.prototype,
    members: upsertMembers({
      methods: Map.prototype,
      // Negative zero is kept as zero
      toKey: key => (key === 0 ? 0 : key)
    })
  });
  define({
    target: WeakMap.prototype,
    members: upsertMembers({
      methods: WeakMap.prototype,
      toKey(key) {
        // It refuses the keys that a WeakMap refuses, and the callback must not run for one
        construct(WeakRef, [key]);
        return key;
      }
    })
  });
}
