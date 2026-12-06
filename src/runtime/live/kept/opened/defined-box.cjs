// @ts-check
// The box of a `define*` quick pick or input box. While developing it outlives its code: each version sets it up through
// a view of its own, which a hot swap revokes, so the old listeners are gone and the old code changes nothing anymore.
"use strict";
/** Where the live API's `window` offers a box that can stay open over a swap. */
const DEFINED_BOX = Symbol.for("vscode-svelte.definedBox");

/** The functions of `window` that make a box. */
/** @typedef {"createQuickPick" | "createInputBox"} BoxKind */

/**
 * @template [Box=any]
 * @typedef {object} DefinedBox
 * @property {Box} box  What the set-up gets
 * @property {() => void} withdraw  The registration that opened it is disposed
 */

/**
 * @param {{ vscode: typeof import("vscode"), kind: BoxKind }} parts
 * @returns {DefinedBox}
 */
function openDefinedBox({ vscode, kind }) {
  const window = /** @type {any} */ (vscode.window);
  if (window[DEFINED_BOX]) {
    return window[DEFINED_BOX](kind);
  }

  const box = window[kind]();
  return {
    box,
    withdraw: () => box.dispose()
  };
}

module.exports = {
  DEFINED_BOX,
  openDefinedBox
};
