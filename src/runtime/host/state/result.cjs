// @ts-check
// What a step of the swapping modules answers: its value, or the typed reason it failed. A throw is left to the places
// VS Code's own API or the loader contract demand one
"use strict";

/** Why a step failed; the log and the status line say it by this name. */
const Reason = Object.freeze({
  LOAD_FAILED: "load-failed",
  ACTIVATE_FAILED: "activate-failed",
  DEACTIVATE_FAILED: "deactivate-failed",
  NOT_RUNNING: "not-running",
  ILLEGAL_TRANSITION: "illegal-transition",
  GRAPH_BROKEN: "graph-broken",
  STOP_FAILED: "stop-failed",
  TAKEOVER_LOST: "takeover-lost"
});

/** @typedef {typeof Reason[keyof typeof Reason]} ReasonKind */
/**
 * @typedef {object} Failure
 * @property {ReasonKind} kind One of `Reason`.
 * @property {string} message The first line of what went wrong.
 * @property {unknown} [cause] What was thrown, for the full text in the log.
 * @property {boolean} [isRestored] For a failed switch: whether the previous version runs again.
 */
/**
 * @template T
 * @typedef {{ ok: true, value: T } | { ok: false, error: Failure }} Result
 */

/**
 * @template T
 * @param {T} value
 * @returns {{ ok: true, value: T }}
 */
function ok(value) {
  return {
    ok: true,
    value
  };
}

/**
 * @param {{ kind: ReasonKind, cause?: unknown, message?: string, isRestored?: boolean }} parts
 * @returns {{ ok: false, error: Failure }}
 */
function fail({ kind, cause, message, isRestored }) {
  const [first = ""] = String(message ?? Object(cause).message ?? cause ?? kind).split("\n");
  /** @type {Failure} */
  const error = {
    kind,
    message: first
  };
  if (cause !== undefined) {
    error.cause = cause;
  }

  if (isRestored !== undefined) {
    error.isRestored = isRestored;
  }

  return {
    ok: false,
    error
  };
}

/** @param {Failure} failure The line the log carries: the reason, then what was said. */
function describeFailure({ kind, message }) {
  return `${kind}: ${message}`;
}

module.exports = {
  Reason,
  ok,
  fail,
  describeFailure
};
