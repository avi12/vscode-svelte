// @ts-check
// The box of a `define*` quick pick or input box. While developing it outlives its code: each version sets it up through
// a view of its own, which a hot swap revokes, so the old listeners are gone and the old code changes nothing anymore.
"use strict";
const { disposeAll } = require("../../disposables.cjs");
const { EVENT_NAME } = require("../../forward.cjs");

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

/** What a set-up decides, which the next one starts from scratch. What the user typed is not among them. */
const SET_UP_PROPERTIES = /** @type {const} */ ([
  "title",
  "step",
  "totalSteps",
  "enabled",
  "busy",
  "ignoreFocusOut",
  "placeholder",
  "buttons",
  "items",
  "canSelectMany",
  "matchOnDescription",
  "matchOnDetail",
  "keepScrollPosition",
  "password",
  "prompt",
  "validationMessage"
]);

/** What the user typed and selected, which the set-up of a box that stayed open does not replace. */
const TYPED_PROPERTIES = new Set(["value", "valueSelection"]);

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

/**
 * @param {object} box  A new one
 * @returns {Record<string, unknown>} What it has before any set-up
 */
function initialStateOf(box) {
  const properties = /** @type {Record<string, unknown>} */ (box);
  return Object.fromEntries(SET_UP_PROPERTIES.filter(name => name in box).map(name => [name, properties[name]]));
}

/** @param {{ box: object, initial: Record<string, unknown> }} parts */
function resetState({ box, initial }) {
  const properties = /** @type {Record<string, unknown>} */ (box);
  for (const [name, value] of Object.entries(initial)) {
    if (properties[name] !== value) {
      properties[name] = value;
    }
  }
}

/**
 * One version's access to a box.
 * @template {object} Box
 * @param {object} parts
 * @param {Box} parts.box
 * @param {boolean} parts.isKept  Whether the user already typed in it, until the view shows it
 */
function createBoxView({ box, isKept }) {
  /** @type {import("../../disposables.cjs").Disposable[]} */
  const subscriptions = [];
  let isRevoked = false;
  let isTypedKept = isKept;
  const view = new Proxy(box, {
    get(target, key) {
      const value = /** @type {any} */ (target)[key];
      if (typeof value !== "function") {
        return value;
      }

      return (/** @type {unknown[]} */ ...args) => {
        if (isRevoked) {
          return {
            dispose() {}
          };
        }

        if (key === "show") {
          isTypedKept = false;
        }

        const result = value.apply(target, args);
        if (EVENT_NAME.test(String(key))) {
          subscriptions.push(result);
        }

        return result;
      };
    },
    set(target, key, value) {
      const isIgnored = isRevoked || (isTypedKept && TYPED_PROPERTIES.has(String(key)));
      if (!isIgnored) {
        /** @type {any} */ (target)[key] = value;
      }

      return true;
    }
  });
  return {
    view,
    /** @returns {unknown[]} What removing the listeners threw */
    revoke() {
      isRevoked = true;
      return disposeAll(subscriptions.splice(0));
    }
  };
}

module.exports = {
  DEFINED_BOX,
  openDefinedBox,
  initialStateOf,
  resetState,
  createBoxView
};
