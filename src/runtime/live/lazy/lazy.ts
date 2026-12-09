// A surface of the live API is required and built when first touched, not when the API is made, so a module that
// swapped in since is the version that gets used, and one never touched is never loaded

/** @param build - Requires the surface's module and makes it, so it runs once and at the first touch. */
export function lazily<T>(build: () => T): {
  get: () => T;
  isBuilt: () => boolean;
} {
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
 * An object that stands for one built at its first touch: reading, writing or listing any member builds it, so passing
 * it around loads nothing. A getter or a method runs with the built object as its receiver.
 * @param holder - Builds the object, as `lazily` does.
 */
export function deferred<T extends object>(holder: { get: () => T }): T {
  /** The built object, whose members are read and written by any key. */
  function built() {
    return holder.get() as Record<PropertyKey, unknown>;
  }

  const handler: ProxyHandler<object> = {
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
  return new Proxy({}, handler) as T;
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
}): T {
  for (const name of names) {
    Object.defineProperty(target, name, {
      configurable: true,
      enumerable: true,
      get: () => resolve()[name]
    });
  }
  return target;
}
