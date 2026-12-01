// @ts-check
// The `vscode` module as a live-developed extension's host modules see it. Every edit re-runs the extension's
// an entrypoint's `activate` as a new generation, so this records each disposable that creates and disposes them when
// its next generation takes over. What a window reload would lose is kept instead: webview views and custom editors stay
// registered once and are resolved again by the new generation's provider (their pages keep their state), and output
// channels keep their logs.
"use strict";
const { createCustomEditorRegistrar } = require("./live/custom-editors.cjs");
const { disposeAll } = require("./live/disposables.cjs");
const { forward, isNamespace } = require("./live/forward.cjs");
const { createGeneration } = require("./live/generation.cjs");
const { createInsetKeeper } = require("./live/insets.cjs");
const { createOrphanPanels } = require("./live/orphan-panels.cjs");
const { createOutputChannels } = require("./live/output-channels.cjs");
const { createSurfaces } = require("./live/surfaces.cjs");
const { createViewRegistrar } = require("./live/views.cjs");

/** @typedef {import("./live/disposables.cjs").Disposable} Disposable */
/**
 * What the live API calls on the `vscode` module itself; every other property is forwarded untouched.
 * @typedef {object} VscodeModule
 * @property {new (callOnDispose: () => unknown) => Disposable} Disposable  VS Code's disposable class
 * @property {new () => import("vscode").EventEmitter<any>} EventEmitter  VS Code's event emitter class
 * @property {{
 *   registerWebviewViewProvider: import("./live/views.cjs").Register,
 *   registerCustomEditorProvider: import("./live/custom-editors.cjs").Register,
 *   createOutputChannel(name: string, ...rest: unknown[]): Disposable
 * } & Partial<import("./live/orphan-panels.cjs").PanelWindow>} window  The namespace whose views, editors and output channels outlive generations
 */

/**
 * Wraps the `vscode` module so each generation of a live-developed extension can be disposed as a whole, while its
 * webview views, custom editors and output channels live on into the next one.
 * @template {VscodeModule} M
 * @param {object} parts
 * @param {M} parts.vscode  The real module
 * @param {string} parts.swapMessage  Keys the message posted to a kept webview's page once the new generation has
 *   adopted it
 * @param {string} parts.reloadMarker  Starts what a page's reload appends to its webview's HTML
 * @param {Parameters<typeof createOrphanPanels>[0]["state"]} [parts.panelState]  Remembers the opened panels
 * @param {() => string | undefined} [parts.ownerOf]  The entrypoint the running code serves, outside its async context
 */
function createLiveApi({ vscode, swapMessage, reloadMarker, ownerOf, panelState }) {
  const generation = createGeneration(ownerOf);
  const surfaces = createSurfaces({
    vscode,
    generation,
    swapMessage,
    reloadMarker
  });
  const views = createViewRegistrar({
    window: vscode.window,
    surfaces
  });
  const customEditors = createCustomEditorRegistrar({
    vscode,
    generation,
    surfaces
  });
  const channels = createOutputChannels({
    window: vscode.window,
    generation
  });

  const insets = createInsetKeeper({ window: vscode.window });

  const panels = createOrphanPanels({
    window: vscode.window,
    state: panelState
  });

  // Wrapped first, so the cached `window` wrapper is the one carrying the overrides. They take VS Code's own
  // parameters, since host modules call them as `window`'s functions
  generation.wrap({
    real: vscode.window,
    overrides: {
      registerWebviewViewProvider: views.registerWebviewViewProvider,
      registerCustomEditorProvider: customEditors.register,
      createOutputChannel: channels.createOutputChannel,
      /**
       * @param {any} editor
       * @param {...any} rest
       */
      createWebviewTextEditorInset: (editor, ...rest) => generation.adopt(insets.create(editor, ...rest)),
      /**
       * @param {string} viewType
       * @param {...any} rest
       */
      createWebviewPanel: (viewType, ...rest) =>
        generation.adopt(panels.overrides.createWebviewPanel(viewType, ...rest)),
      /**
       * @param {string} viewType
       * @param {any} serializer
       */
      registerWebviewPanelSerializer: (viewType, serializer) =>
        generation.adopt(panels.overrides.registerWebviewPanelSerializer(viewType, serializer))
    }
  });

  /** @type {M & { readonly default: M }} */
  const api = forward({
    real: vscode,
    // `import vscode from "vscode"` reads `default`, which the CommonJS module itself lacks
    extra: {
      get default() {
        return api;
      }
    },
    // Classes, enums and `version` pass through untouched, so `new api.EventEmitter()` stays VS Code's own
    answer: value => (isNamespace(value) ? generation.wrap({ real: value }) : value)
  });

  /**
   * The extension context as an entrypoint's `activate` gets it: subscriptions to its events, such as
   * `secrets.onDidChange`, belong to the entrypoint, and `context.subscriptions` is its own.
   * @template {object} C
   * @param {{ context: C, subscriptions?: unknown[] }} parts
   * @returns {C}
   */
  function wrapContext({ context, subscriptions }) {
    const wrapped = generation.wrap({ real: context });
    return subscriptions === undefined
      ? wrapped
      : forward({
          real: wrapped,
          extra: {
            subscriptions
          },
          answer: value => value
        });
  }

  /**
   * After a new generation's `activate`: resolves every open kept view and custom editor with the provider now
   * registered for its type, then tells its page the swap happened.
   * @returns {Promise<unknown[]>} What failed to move to the new generation
   */
  async function adoptViews() {
    const errors = await surfaces.adopt();
    insets.endSwap();
    return [...errors, ...customEditors.takeErrors()];
  }

  /**
   * Loader shutdown: disposes the running generation, then the kept registrations and output channels.
   * @returns {unknown[]} The errors the disposes threw
   */
  function dispose() {
    insets.dispose();
    return [...generation.dispose(), ...surfaces.dispose(), ...disposeAll(channels.release())];
  }

  return {
    api,
    wrapContext,
    runInScope: generation.run,
    disposeGeneration: generation.dispose,
    beginSwap: insets.beginSwap,
    adoptViews,
    closeOrphanPanels: panels.close,
    dispose
  };
}

module.exports = { createLiveApi };
