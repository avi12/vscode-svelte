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

module.exports = {
  isDisposable,
  disposeAll
};
