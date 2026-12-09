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

module.exports = { lazily };
