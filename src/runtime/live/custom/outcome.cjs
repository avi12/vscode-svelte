// @ts-check
// What a custom document or editor lookup answers, so only the provider VS Code calls throws.
"use strict";

/** Why a lookup found nothing. */
const Missing = Object.freeze(
  /** @type {const} */ ({
    DOCUMENT: "no-document",
    EDITOR: "no-editor"
  })
);

/** @typedef {typeof Missing[keyof typeof Missing]} MissingReason */
/** @typedef {{ reason: MissingReason, uri: import("vscode").Uri }} Failure */
/**
 * @template T
 * @typedef {{ ok: true, value: T } | { ok: false, error: Failure }} Outcome
 */

/**
 * @template T
 * @param {T} value
 * @returns {{ ok: true, value: T }}
 */
function found(value) {
  return {
    ok: true,
    value
  };
}

/**
 * @param {Failure} error
 * @returns {{ ok: false, error: Failure }}
 */
function missing(error) {
  return {
    ok: false,
    error
  };
}

/**
 * What the message of an error says about a failure.
 * @param {Failure} failure
 * @returns {string}
 */
function describe({ reason, uri }) {
  return reason === Missing.DOCUMENT
    ? `No custom document is open for ${uri}`
    : `The extension's new version has no editor for ${uri} yet`;
}

/**
 * The adapter edge: VS Code expects a provider to throw, so this is where a failure becomes one.
 * @template T
 * @param {Outcome<T>} outcome
 * @returns {T}
 */
function orThrow(outcome) {
  if (!outcome.ok) {
    throw new Error(describe(outcome.error));
  }

  return outcome.value;
}

module.exports = {
  Missing,
  found,
  missing,
  orThrow,
  describe
};
