// @ts-check
// A surface of the live API is required and built when first touched, not when the API is made, so a module that
// swapped in since is the version that gets used, and one never touched is never loaded
"use strict";

/**
 * @template T
 * @param {() => T} build Requires the surface's module and makes it, so it runs once and at the first touch.
 * @returns {{ get: () => T, isBuilt: () => boolean }}
 */
function lazily(build) {
  /** @type {{ value: T } | undefined} */
  let built;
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
 * @template {object} T
 * @param {{ get: () => T }} holder Builds the object, as `lazily` does.
 * @returns {T}
 */
function deferred(holder) {
  /** The built object, whose members are read and written by any key. */
  function built() {
    return /** @type {Record<PropertyKey, unknown>} */ (holder.get());
  }
  /** @type {ProxyHandler<object>} */
  const handler = {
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
  return /** @type {T} */ (new Proxy({}, handler));
}

/**
 * Adds members that are read from `resolve()` each time, so the object they come from is made at the first read.
 * @template {object} T
 * @param {object} parts
 * @param {T} parts.target  Gets the members; it is not spread, since that would read them
 * @param {readonly PropertyKey[]} parts.names
 * @param {() => Record<PropertyKey, unknown>} parts.resolve
 * @returns {T}
 */
function withLazyMembers({ target, names, resolve }) {
  for (const name of names) {
    Object.defineProperty(target, name, {
      configurable: true,
      enumerable: true,
      get: () => resolve()[name]
    });
  }
  return target;
}

module.exports = {
  lazily,
  deferred,
  withLazyMembers
};
