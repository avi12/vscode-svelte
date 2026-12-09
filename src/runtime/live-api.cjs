// @ts-check
// The `vscode` module as a live-developed extension's host modules see it. Every edit re-runs an entrypoint's
// `activate` as a new generation, so this records each disposable that creates and disposes them when its next
// generation takes over. What is on screen is kept instead: webview views and custom editors stay registered once and
// are resolved again by the new generation's provider (their pages keep their state), and `live/kept/` keeps the rest.
// Making the API loads none of those modules (`live/lazy/parts.cjs`): each is required, so at its current version,
// when first touched.
"use strict";
const { deferred, lazily } = require("./live/lazy/lazy.cjs");
const { createLazyParts } = require("./live/lazy/parts.cjs");
const { createStore } = require("./swap/kernel.cjs");

/** @typedef {import("./live/disposables.cjs").Disposable} Disposable */
/**
 * What the live API calls on the `vscode` module itself; every other property is forwarded untouched.
 * @typedef {object} VscodeModule
 * @property {new (callOnDispose: () => unknown) => Disposable} Disposable  VS Code's disposable class
 * @property {new () => import("vscode").EventEmitter<any>} EventEmitter  VS Code's event emitter class
 * @property {typeof import("vscode").ExtensionMode} [ExtensionMode]  VS Code's modes, which the context is given in
 * @property {{ getExtension: (...args: any[]) => any, all: readonly any[] }} [extensions]  Whose lookups answer for the source
 * @property {{ executeCommand?: (...args: any[]) => unknown, [name: string]: unknown }} [commands]  Whose `setContext` is noted
 * @property {{
 *   registerWebviewViewProvider: import("./live/views.cjs").Register,
 *   registerCustomEditorProvider: import("./live/custom/custom-editors.cjs").Register
 *   withProgress?: (...args: any[]) => any
 * } & import("./live/kept/index.cjs").KeptWindow & Partial<import("./live/orphan-panels.cjs").PanelWindow>} window  The
 *   namespace whose views, editors and kept resources outlive generations
 */
/**
 * Wraps the `vscode` module so each generation of a live-developed extension can be disposed as a whole, while its
 * webview views, custom editors and on-screen resources live on into the next one.
 * @template {VscodeModule} M
 * @param {object} parts
 * @param {M} parts.vscode  The real module
 * @param {string} parts.swapMessage  Keys the message posted to a kept webview's page once the new generation has
 *   adopted it
 * @param {Parameters<typeof import("./live/orphan-panels.cjs").createOrphanPanels>[0]["state"]} [parts.panelState]
 *   Remembers the opened panels
 * @param {() => string | undefined} [parts.ownerOf]  The entrypoint the running code serves, outside its async context
 * @param {object} [parts.l10n]  Answers `vscode.l10n` in place of VS Code's, which never rereads its bundle
 * @param {(line: string) => void} [parts.note]  Says what a swap left pending
 * @param {import("./swap/kernel.cjs").Store} [parts.store]  That of the version this one takes over from
 * @param {(item: any) => any} [parts.treeItem]  What VS Code is given for a tree item
 * @param {() => unknown} [parts.manifest]  The extension's description now, which holds the views it contributes
 * @param {() => string | undefined} [parts.ownId]  The extension's id
 * @param {boolean} [parts.hasPageClient]  Whether pages take their new versions in place
 * @param {{ registry: import("./live/progress.cjs").OperationsPort, generationOf: () => number }} [parts.operations]
 *   The operations in flight; with them `window.withProgress` is an operation
 */
function createLiveApi(parts) {
  const { vscode, swapMessage, ownerOf, panelState, l10n, note, store = createStore(), treeItem } = parts;
  const { manifest = () => undefined, ownId = () => undefined } = parts;
  const { generation, handles, surfaces, storage, panels, linkCommands, kept, views, customEditors, insets } =
    createLazyParts({
      vscode,
      swapMessage,
      store,
      ownerOf,
      panelState,
      note,
      treeItem,
      manifest,
      ownId,
      hasPageClient: parts.hasPageClient,
      operations: parts.operations
    });

  const modules = /** @type {Record<string, object | undefined>} */ (/** @type {unknown} */ (vscode));
  /** Built at the first touch, with the forward and answers of the version then current. */
  const forwarding = lazily(() => {
    const { createForward, isNamespace } = require("./live/forward.cjs");
    const answers = store.escape({
      prefix: "api",
      functions: {
        // Classes, enums and `version` pass through untouched, so `new api.EventEmitter()` stays VS Code's own
        namespaced: (/** @type {unknown} */ value) => (isNamespace(value) ? generation.wrap({ real: value }) : value),
        untouched: (/** @type {unknown} */ value) => value
      }
    });
    return {
      forward: createForward(store),
      answers
    };
  });
  const markdown = /** @type {{ MarkdownString?: new (...args: any[]) => any }} */ (modules).MarkdownString;
  const markdownString = lazily(() =>
    require("./live/markdown-string.cjs").createMarkdownString({
      base: /** @type {NonNullable<typeof markdown>} */ (markdown),
      links: linkCommands
    })
  );

  /** The one `api` object of the store, which every version's shell resolves to. */
  const shell = store.state({
    name: "api.shell",
    create() {
      const holder = {
        resolve: /** @type {() => any} */ (() => undefined)
      };
      return {
        holder,
        proxy: deferred({
          get: () => holder.resolve()
        })
      };
    }
  });
  /** @type {M & { readonly default: M }} */
  const api = shell.proxy;
  shell.holder.resolve = lazily(() => {
    const { forward, answers } = forwarding.get();
    const root = store.state({
      name: "api",
      create() {
        /** @type {import("./live/forward.cjs").Forwarded} */
        const record = {
          real: vscode,
          extra: {},
          answer: answers.namespaced
        };
        return {
          record,
          proxy: forward(record)
        };
      }
    });
    root.record.extra = {
      ...(l10n && {
        l10n
      }),
      // `import vscode from "vscode"` reads `default`, which the CommonJS module itself lacks
      default: api
    };

    if (markdown) {
      // Read, and so built, when an extension first uses it
      Object.defineProperty(root.record.extra, "MarkdownString", {
        enumerable: true,
        configurable: true,
        get: markdownString.get
      });
    }

    return root.proxy;
  }).get;

  /**
   * The extension context as an entrypoint's `activate` gets it: subscriptions to its events, such as
   * `secrets.onDidChange`, belong to the entrypoint, and `context.subscriptions` is its own.
   * @template {object} C
   * @param {{ context: C, subscriptions?: unknown[] }} parts
   * @returns {C}
   */
  function wrapContext({ context, subscriptions }) {
    storage.uri = Object(context).globalStorageUri ?? storage.uri;
    const wrapped = generation.wrap({ real: context });
    const extra = {
      ...require("./live/extensions/own.cjs").developmentMode({
        vscode,
        context
      }),
      ...(subscriptions && {
        subscriptions
      })
    };
    return Object.keys(extra).length === 0
      ? wrapped
      : forwarding.get().forward({
          real: wrapped,
          extra,
          answer: forwarding.get().answers.untouched
        });
  }

  /**
   * Disposes what an entrypoint's generation created, or everything with no `scope`, keeping what outlives it.
   * @param {string} [scope]
   * @returns {unknown[]} The errors the disposes threw
   */
  function disposeGeneration(scope) {
    const errors = generation.dispose(scope);
    // After, so that the disposes of this generation, its own included, are the ones withdrawn
    kept.release(scope);
    return errors;
  }

  /**
   * After a new generation's `activate`: resolves every open kept view and custom editor with the provider now
   * registered for its type, then tells its page the swap happened. What it did not ask for again is disposed, except
   * terminals, panels and comment threads; boxes it disposed come back.
   * @returns {Promise<unknown[]>} What failed to move to the new generation
   */
  async function adoptViews() {
    const errors = await surfaces.adopt();
    handles.resetContexts();
    insets.get().endSwap();
    await kept.readPageStates();
    return [...errors, ...customEditors.get().takeErrors(), ...kept.endSwap()];
  }

  /**
   * Loader shutdown: disposes the running generation, then the kept registrations and resources.
   * Terminals stay open.
   * @returns {unknown[]} The errors the disposes threw
   */
  function dispose() {
    linkCommands.dispose();
    insets.get().dispose();
    handles.dispose();
    return [...disposeGeneration(), ...surfaces.dispose(), ...kept.dispose()];
  }

  /**
   * Gives up every registration, for another extension to make the same ones. Open panels and pages stay; the webview
   * views go to the successor with their pages.
   * @returns {{ errors: unknown[], openPages: number }} What the disposes threw, and how many pages stay behind
   */
  function releaseRegistrations() {
    // The views go to the successor with their pages; the rest of what stays open is told
    views.get().handOff();
    const openPages = surfaces.openCount() + kept.openPanelCount();
    linkCommands.dispose();
    handles.dispose();
    return {
      errors: [...disposeGeneration(), ...surfaces.dispose(), ...kept.releaseRegistrations()],
      openPages
    };
  }

  // The same stand-ins for every version, as the entrypoints and the require hook hold them
  const scoping = store.escape({
    prefix: "api.scope",
    functions: {
      runInScope: /** @type {typeof generation.run} */ (parts => generation.run(parts)),
      currentScope: () => generation.currentScope()
    }
  });

  return {
    releaseRegistrations,
    refreshTrees: () => kept.refreshTrees(),
    api,
    /** VS Code's own, whose `Extension` class every extension reads `exports` through. */
    extensions: vscode.extensions,
    wrapContext,
    ...scoping,
    disposeGeneration,
    handles,
    beginSwap: () => insets.get().beginSwap(),
    visibleViews: () => views.get().visibleViews(),
    forgetViews: (/** @type {Parameters<typeof kept.forgetViews>} */ ...args) => kept.forgetViews(...args),
    adoptViews,
    closeOrphanPanels: () => panels.close(),
    dispose
  };
}

module.exports = { createLiveApi };
