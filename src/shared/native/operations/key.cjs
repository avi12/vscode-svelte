// The one name of the slot that detached operations live in, which the TypeScript API and the runtime both read
"use strict";

/** The `globalThis` slot of the detached operations, so a swapped module and the runtime see the same ones. */
const OPERATIONS_SLOT = Symbol.for("vscode-svelte.detached-operations");

/** Why an operation's signal aborted, which is the signal's `reason`. */
/** Where the runtime may offer `onRetire(callback)`, to close what is tied to a generation. */
const GENERATION_HOST_SLOT = Symbol.for("vscode-svelte.generation-host");

const AbortCause = Object.freeze({
  USER: "user",
  SHUTDOWN: "shutdown",
  MAX_HOLD: "max-hold"
});

/**
 * Aborts every detached operation, for the end of the extension. A swap never calls this.
 * @param {object} host The global object that holds the slot
 * @returns {number} How many were running
 */
function shutdownOperations(host = globalThis) {
  const state = Object(host)[OPERATIONS_SLOT];
  const running = state instanceof Object && state.running instanceof Map ? [...state.running.values()] : [];
  const resources = state instanceof Object && state.resources instanceof Map ? [...state.resources.values()] : [];
  for (const held of resources) {
    held.controller.abort(AbortCause.SHUTDOWN);
  }
  for (const operation of running) {
    operation.controller.abort(AbortCause.SHUTDOWN);
  }
  return running.length;
}

module.exports = {
  OPERATIONS_SLOT,
  GENERATION_HOST_SLOT,
  AbortCause,
  shutdownOperations
};
