// @ts-check
// What a step of the relay answers: its value, or the typed reason it failed. A throw is left to the edges the platform
// demands one at: `fetch` rejecting, a stream erroring, a handler of the extension's code
"use strict";
const { ok } = require("../host/state/result.cjs");
const { FailureReason } = require("./wire.generated.cjs");

/**
 * Why a relay step failed. `upstream`, `taken-over` and `stalled` are the wire's `FailureReason`, which the relay
 * sends beside the message; the rest are what only this side can see.
 */
const RelayFailure = Object.freeze({
  UPSTREAM: FailureReason.UPSTREAM,
  TAKEN_OVER: FailureReason.TAKEN_OVER,
  STALLED: FailureReason.STALLED,
  PIPE_CLOSED: "pipe-closed",
  START_FAILED: "start-failed",
  UNREADABLE_ANSWER: "unreadable-answer",
  ABORTED: "aborted",
  BINARY_UNAVAILABLE: "binary-unavailable",
  SCHEMA_UNAVAILABLE: "schema-unavailable",
  REQUEST_FAILED: "request-failed",
  HANDLER_FAILED: "handler-failed"
});

/** @typedef {typeof RelayFailure[keyof typeof RelayFailure]} RelayReason */
/**
 * @typedef {object} Failed
 * @property {RelayReason} reason One of `RelayFailure`.
 * @property {string} message The first line of what went wrong.
 * @property {unknown} [cause] What was thrown or said, for the full text.
 */
/**
 * @template T
 * @typedef {{ ok: true, value: T } | { ok: false, error: Failed }} RelayResult
 */

/**
 * @param {{ reason: RelayReason, cause?: unknown, message?: string }} parts
 * @returns {{ ok: false, error: Failed }}
 */
function fail({ reason, cause, message }) {
  const [first = ""] = String(message ?? Object(cause).message ?? cause ?? reason).split("\n");
  /** @type {Failed} */
  const error = {
    reason,
    message: first
  };
  if (cause !== undefined) {
    error.cause = cause;
  }

  return {
    ok: false,
    error
  };
}

/**
 * The edge to code that throws: its value, or the failure it threw as.
 * @template T
 * @param {{ run: () => T, reason: RelayReason }} parts
 * @returns {RelayResult<T>}
 */
function attempt({ run, reason }) {
  try {
    return ok(run());
  } catch (cause) {
    return fail({
      reason,
      cause
    });
  }
}

/**
 * `attempt` for code that rejects.
 * @template T
 * @param {{ run: () => T | Promise<T>, reason: RelayReason }} parts
 * @returns {Promise<RelayResult<T>>}
 */
async function attemptAsync({ run, reason }) {
  try {
    return ok(await run());
  } catch (cause) {
    return fail({
      reason,
      cause
    });
  }
}

/** The error `fetch` rejects with for a failure: what the platform demands, with the reason beside the cause. @param {Failed} failed */
function toFetchError({ reason, message }) {
  return new TypeError("fetch failed", { cause: Object.assign(new Error(message), { reason }) });
}

module.exports = {
  RelayFailure,
  ok,
  fail,
  attempt,
  attemptAsync,
  toFetchError
};
