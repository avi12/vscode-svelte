// @ts-check
// What the loader writes to its output channel about errors
"use strict";

/** @typedef {(message: string) => void} Log */

/**
 * The stack, plus Vite's code frame when the stack doesn't carry it.
 * @param {unknown} error
 */
function describeError(error) {
  if (typeof error !== "object" || error === null) {
    return String(error);
  }

  /** @type {{ stack?: unknown, message?: unknown, frame?: unknown }} */
  const details = error;
  const { stack, message, frame } = details;
  const text = String(stack ?? message ?? error);
  return typeof frame === "string" && !text.includes(frame) ? `${text}\n${frame}` : text;
}

/**
 * @param {object} parts
 * @param {unknown[]} parts.errors What disposing threw; the rest was disposed regardless.
 * @param {Log} parts.log
 */
function logDisposeErrors({ errors, log }) {
  for (const error of errors) {
    log(`A disposable threw while disposing\n${describeError(error)}`);
  }
}

module.exports = {
  describeError,
  logDisposeErrors
};
