// @ts-check
"use strict";

/** @typedef {{ dispose(): unknown }} Disposable */

/**
 * @param {unknown} value
 * @returns {value is Disposable}
 */
function isDisposable(value) {
  return typeof value === "object" && value !== null && "dispose" in value && typeof value.dispose === "function";
}

/**
 * Disposes each in order, guarding every one.
 * @param {Iterable<Disposable>} disposables
 * @returns {unknown[]} The errors the disposes threw
 */
function disposeAll(disposables) {
  /** @type {unknown[]} */
  const errors = [];
  for (const disposable of disposables) {
    try {
      disposable.dispose();
    } catch (error) {
      errors.push(error);
    }
  }
  return errors;
}

/** Where a handle is on its way out: made and running, being cancelled, then gone. */
const Phase = Object.freeze(
  /** @type {const} */ ({
    LIVE: "live",
    DISPOSING: "disposing",
    DISPOSED: "disposed"
  })
);
/** @typedef {typeof Phase[keyof typeof Phase]} PhaseName */

/** Each phase, with the ones it may move to; a handle that ends by itself skips `DISPOSING`. */
const MOVES = Object.freeze(
  /** @type {Record<PhaseName, readonly PhaseName[]>} */ ({
    [Phase.LIVE]: [Phase.DISPOSING, Phase.DISPOSED],
    [Phase.DISPOSING]: [Phase.DISPOSED],
    [Phase.DISPOSED]: []
  })
);

/**
 * The phase of a handle noted before phases existed, which a newer version of this module may find in the store.
 * @param {{ phase?: PhaseName }} handle
 * @returns {PhaseName}
 */
function phaseOf(handle) {
  return handle.phase ?? Phase.LIVE;
}

/**
 * Moves the handle to `to` if the table allows it.
 * @param {{ handle: { phase?: PhaseName }, to: PhaseName }} parts
 * @returns {{ ok: true } | { ok: false, error: { reason: "illegal-move", from: PhaseName, to: PhaseName } }}
 */
function advance({ handle, to }) {
  const from = phaseOf(handle);
  if (!MOVES[from].includes(to)) {
    return {
      ok: false,
      error: {
        reason: "illegal-move",
        from,
        to
      }
    };
  }

  handle.phase = to;
  return { ok: true };
}

module.exports = {
  Phase,
  MOVES,
  phaseOf,
  advance,
  isDisposable,
  disposeAll
};
