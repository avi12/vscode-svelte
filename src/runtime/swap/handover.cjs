// @ts-check
// Whether what a session hands to the next version of the runtime is of a shape that version can take over
"use strict";

/**
 * Raise it with any change to what is handed over: the state in the store, the records its stand-ins are bound to, the
 * members of a stand-in object VS Code holds, or the core's own fields. The entrypoints then restart.
 */
const CORE_VERSION = 2;

/**
 * @template {{ version: number, discard?: (() => Promise<void>) | undefined }} C
 * @param {C | undefined} handed  What the previous session released
 * @returns {Promise<C | undefined>} It, or `undefined` once all it ran is stopped, to start anew
 */
async function takeOver(handed) {
  if (!handed) {
    return undefined;
  }

  const { discard } = handed;
  handed.discard = undefined;

  if (handed.version === CORE_VERSION) {
    return handed;
  }

  await discard?.();
  return undefined;
}

module.exports = {
  CORE_VERSION,
  takeOver
};
