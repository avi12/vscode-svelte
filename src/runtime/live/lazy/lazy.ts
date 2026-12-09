// A surface of the live API is required and built when first touched, not when the API is made, so a module that
// swapped in since is the version that gets used, and one never touched is never loaded

import { isObject } from "#runtime/shared/zod/shapes.ts";

/**
 * Holds what `build` makes, made at the first `get`.
 * @param build - Requires the surface's module and makes it, so it runs once and at the first touch.
 */
export function lazily<T>(build: () => T) {
  let built: { value: T } | undefined;
  return {
    get() {
      built ??= { value: build() };
      return built.value;
    },
    isBuilt: () => built !== undefined
  };
}

/**
 * Makes holders as `lazily` does, and remembers by name in the store which were built. `rebuild` builds those of the
 * version before: what VS Code already holds calls into them through stand-ins that run the old code until the new
 * version of a surface is made, and nothing else may touch it.
 * @param built - The names, which outlive a swap
 */
export function createSurfaceHolders(built: Set<string>) {
  const holders = new Map<string, { get: () => unknown }>();
  return {
    hold<T>({ name, build }: { name: string; build: () => T }) {
      const holder = lazily(() => {
        const value = build();
        built.add(name);
        return value;
      });
      holders.set(name, holder);
      return holder;
    },
    rebuild() {
      for (const name of built) {
        holders.get(name)?.get();
      }
    }
  };
}

/**
 * An object that stands for one built at its first touch: reading, writing or listing any member builds it, so passing
 * it around loads nothing. A getter or a method runs with the built object as its receiver.
 * @param holder - Builds the object, as `lazily` does.
 */
export function deferred<T extends object>(holder: { get: () => T }) {
  /** The built object, whose members are read and written by any key. */
  function built() {
    const value: unknown = holder.get();
    if (!isObject(value)) {
      throw new TypeError("Only an object can be stood for");
    }

    return value;
  }

  const handler: ProxyHandler<T> = {
    get: (_target, key) => built()[key],
    set(_target, key, value) {
      built()[key] = value;
      return true;
    },
    has: (_target, key) => key in built(),
    ownKeys: () => [...Object.getOwnPropertyNames(built()), ...Object.getOwnPropertySymbols(built())],
    getOwnPropertyDescriptor: (_target, key) => Object.getOwnPropertyDescriptor(built(), key),
    defineProperty(_target, key, descriptor) {
      Object.defineProperty(built(), key, descriptor);
      return true;
    },
    deleteProperty(_target, key) {
      delete built()[key];
      return true;
    },
    getPrototypeOf: () => Object.getPrototypeOf(built())
  };
  // An empty object, as every trap answers from the built one instead
  return new Proxy<T>(Object.create(Object.prototype), handler);
}

/**
 * Adds members that are read from `resolve()` each time, so the object they come from is made at the first read.
 */
export function withLazyMembers<T extends object>({
  target,
  names,
  resolve
}: {
  /** Gets the members; it is not spread, since that would read them */
  target: T;
  names: readonly PropertyKey[];
  resolve: () => Record<PropertyKey, unknown>;
}) {
  for (const name of names) {
    Object.defineProperty(target, name, {
      configurable: true,
      enumerable: true,
      get: () => resolve()[name]
    });
  }
  return target;
}
