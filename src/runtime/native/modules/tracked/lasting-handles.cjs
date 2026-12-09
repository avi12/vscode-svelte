// @ts-check
// The handles the library itself keeps across hot swaps, such as a device page's server: no generation's end closes
// them. The library's modules add them to the set, which they share with this one by its symbol
"use strict";

const LASTING_HANDLES = Symbol.for("vscode-svelte.lasting-handles");

/** @returns {WeakSet<object>} */
function lastingHandles() {
  const shared = Object(globalThis);
  shared[LASTING_HANDLES] ??= new WeakSet();
  return shared[LASTING_HANDLES];
}

/** @param {unknown} handle */
function isKeptOverSwaps(handle) {
  return typeof handle === "object" && handle !== null && lastingHandles().has(handle);
}

module.exports = {
  isKeptOverSwaps
};
