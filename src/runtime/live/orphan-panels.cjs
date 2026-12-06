// @ts-check
// An extension host restart leaves the panels the extension opened as dead tabs, which the new host cannot reach:
// the loader remembers their view types and closes the tabs left behind
"use strict";
const { createStore } = require("../swap/kernel.cjs");

/** Where the view types of the opened panels are kept, in the workspace's state. */
const STATE_KEY = "vscodeSvelte.panelViewTypes";
/** What VS Code puts before a panel's view type in its tab. */
const TAB_PREFIX = "mainThreadWebview-";

/** @typedef {{ input: unknown }} Tab */
/**
 * What this uses of `vscode.window`.
 * @typedef {object} PanelWindow
 * @property {(viewType: string, ...rest: any[]) => unknown} createWebviewPanel Opens a panel.
 * @property {(viewType: string, serializer: any) => unknown} registerWebviewPanelSerializer Restores panels.
 * @property {{ all: readonly { tabs: readonly Tab[] }[], close?(tabs: any): unknown }} tabGroups The open tabs.
 */

/** @param {unknown} input */
function viewTypeOf(input) {
  const isWebview = typeof input === "object" && input !== null && "viewType" in input;
  return isWebview ? String(input.viewType).replace(TAB_PREFIX, "") : undefined;
}

/**
 * Takes note of the tabs there before the extension runs; call `close` once its entrypoints have started.
 * @param {object} parts
 * @param {Partial<PanelWindow>} parts.window The real `vscode.window`.
 * @param {{ get(key: string): unknown, update(key: string, value: string[]): unknown } | undefined} parts.state
 * @param {import("../swap/kernel.cjs").Store} [parts.store]
 */
function createOrphanPanels({ window, state, store = createStore() }) {
  const { opened, leftBehind, restored } = store.state({
    name: "orphanPanels",
    create() {
      const kept = state?.get(STATE_KEY);
      return {
        opened: new Set(Array.isArray(kept) ? kept.map(String) : []),
        leftBehind: window.tabGroups?.all.flatMap(group => group.tabs) ?? [],
        /** Restored by VS Code through their serializer, so not dead. */
        restored: /** @type {Set<string>} */ (new Set())
      };
    }
  });
  return {
    /** The members of `window` that take note of view types. */
    overrides: store.escape({
      prefix: "orphanPanels",
      functions: {
        /**
         * @param {string} viewType
         * @param {...any} rest
         */
        createWebviewPanel(/** @type {string} */ viewType, /** @type {any[]} */ ...rest) {
          if (!opened.has(viewType)) {
            opened.add(viewType);
            state?.update(STATE_KEY, [...opened]);
          }

          return window.createWebviewPanel?.(viewType, ...rest);
        },
        /**
         * @param {string} viewType
         * @param {any} serializer
         */
        registerWebviewPanelSerializer(/** @type {string} */ viewType, /** @type {any} */ serializer) {
          restored.add(viewType);
          return window.registerWebviewPanelSerializer?.(viewType, serializer);
        }
      }
    }),
    /** Closes the dead tabs, of the panels this extension opened before that no serializer restores. */
    async close() {
      const dead = leftBehind.filter(({ input }) => {
        const viewType = viewTypeOf(input);
        return viewType !== undefined && opened.has(viewType) && !restored.has(viewType);
      });
      if (dead.length > 0) {
        await window.tabGroups?.close?.(dead);
      }
    }
  };
}

module.exports = { createOrphanPanels };
