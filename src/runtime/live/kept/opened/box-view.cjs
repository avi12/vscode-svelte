// @ts-check
// One version's view of a `define*` box that outlives it, and what a set-up starts from.
"use strict";
const { disposeAll } = require("../../disposables.cjs");
const { EVENT_NAME } = require("../../forward.cjs");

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
 * What one view holds.
 * @typedef {object} View
 * @property {object} box  The box it views
 * @property {import("../../disposables.cjs").Disposable[]} subscriptions  The listeners added through it
 * @property {boolean} isRevoked  Whether a later version replaced it
 * @property {boolean} isTypedKept  Whether the user already typed in it, until the view shows it
 */

/** @param {import("../../../swap/kernel.cjs").Store} store */
function createBoxViews(store) {
  const call = store.delegating({
    name: "boxView.call",
    implementation(
      /** @type {{ view: View, key: string | symbol }} */ { view, key },
      /** @type {unknown[]} */ ...args
    ) {
      if (view.isRevoked) {
        return {
          dispose() {}
        };
      }

      if (key === "show") {
        view.isTypedKept = false;
      }

      const result = /** @type {any} */ (view.box)[key].apply(view.box, args);
      if (EVENT_NAME.test(String(key))) {
        view.subscriptions.push(result);
      }

      return result;
    }
  });
  const proxied = store.proxying({
    name: "boxView",
    traps: {
      get(/** @type {View} */ view, key) {
        const value = /** @type {any} */ (view.box)[key];
        return typeof value === "function"
          ? call({
              view,
              key
            })
          : value;
      },
      set(/** @type {View} */ view, key, value) {
        const isIgnored = view.isRevoked || (view.isTypedKept && TYPED_PROPERTIES.has(String(key)));
        if (!isIgnored) {
          /** @type {any} */ (view.box)[key] = value;
        }

        return true;
      }
    }
  });

  return {
    /**
     * One version's access to a box.
     * @template {object} Box
     * @param {{ box: Box, isKept: boolean }} parts
     * @returns {{ view: Box, record: View }}
     */
    createBoxView({ box, isKept }) {
      /** @type {View} */
      const record = {
        box,
        subscriptions: [],
        isRevoked: false,
        isTypedKept: isKept
      };
      return {
        view: proxied(record, box),
        record
      };
    },
    /**
     * @param {View} view
     * @returns {unknown[]} What removing the listeners threw
     */
    revoke(view) {
      view.isRevoked = true;
      return disposeAll(view.subscriptions.splice(0));
    }
  };
}

module.exports = {
  initialStateOf,
  resetState,
  createBoxViews
};
