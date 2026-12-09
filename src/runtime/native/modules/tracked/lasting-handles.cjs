// @ts-check
// The handles the library itself keeps across hot swaps, such as a device page's server: no generation's end closes
// them. The library's modules and the runtime's copy of this one share them
"use strict";

const LASTING_HANDLES = Symbol.for("vscode-svelte.lasting-handles");

/** @returns {WeakSet<object>} */
function lastingHandles() {
  const shared = Object(globalThis);
  shared[LASTING_HANDLES] ??= new WeakSet();
  return shared[LASTING_HANDLES];
}

/** Keeps the handle over swaps: its maker closes it itself. @param {object} handle */
function keepOverSwaps(handle) {
  lastingHandles().add(handle);
}

/** @param {unknown} handle */
function isKeptOverSwaps(handle) {
  return typeof handle === "object" && handle !== null && lastingHandles().has(handle);
}

module.exports = {
  isKeptOverSwaps,
  keepOverSwaps
};
