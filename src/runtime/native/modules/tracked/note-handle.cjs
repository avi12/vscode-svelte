// @ts-check
// Notes a handle so that its owner's end ends it, unless the code handed it on to its next version
"use strict";
const { currentInvocation } = require("../../../live/invocations.cjs");
const { isKeptOverSwaps } = require("./lasting-handles.cjs");

/** @typedef {import("./process-handles.cjs").Owner} Owner */

/** Where a handle is held for the next version of the code, as `swapMemory` keeps it. */
const SWAP_MEMORY = "vscodeSvelteSwapMemory";

/** Whether the code handed it on, or the library keeps it, so it must stay. @param {unknown} handle */
function isHandedOver(handle) {
  if (isKeptOverSwaps(handle)) {
    return true;
  }

  const kept = /** @type {Map<string, unknown> | undefined} */ (Object(globalThis)[SWAP_MEMORY]);
  return [...(kept?.values() ?? [])].some(
    value => value === handle || (typeof value === "object" && value !== null && Object.values(value).includes(handle))
  );
}

/**
 * Notes a handle just made, ended when its owner is unless it was handed over. A connection made while a call into
 * the extension is pending (`isResource`, such as a language server's or a debug adapter's socket) belongs to its
 * session instead: no swap ends it, it ends when it closes or the extension does.
 * @param {{ owner: Owner, handle: unknown, end: () => unknown, isResource?: boolean }} parts
 */
function note({ owner, handle, end, isResource = false }) {
  owner.own({
    isResource: isResource && currentInvocation() !== undefined,
    handle,
    cancel() {
      if (isHandedOver(handle)) {
        return;
      }

      try {
        end();
      } catch {
        // Ended by itself already
      }
    }
  });
}

module.exports = { note };
