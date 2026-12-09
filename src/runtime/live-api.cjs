// @ts-check
// The `vscode` module as a live-developed extension's host modules see it. Every edit re-runs an entrypoint's
// `activate` as a new generation, so this records each disposable that creates and disposes them when its next
// generation takes over. What is on screen is kept instead: webview views and custom editors stay registered once and
// are resolved again by the new generation's provider (their pages keep their state), and `live/kept/` keeps the rest.
"use strict";
const { entriesAt } = require("./entrypoints/contributions.cjs");
const { createExtensionLookups, developmentMode } = require("./live/extensions/own.cjs");
const { createForward, isNamespace } = require("./live/forward.cjs");
const { createGeneration } = require("./live/generation.cjs");
const { createHandles, SET_CONTEXT } = require("./live/handles/registry.cjs");
const { createKept } = require("./live/kept/index.cjs");
const { backupDestination, backupStorage } = require("./live/custom/backups.cjs");
const { lazily } = require("./live/lazy.cjs");
const { createOrphanPanels } = require("./live/orphan-panels.cjs");
const { createSurfaces } = require("./live/surfaces.cjs");
const { createCommandLinks, createLinkCommands } = require("./live/webviews/command-links.cjs");
const { createWidening } = require("./live/webviews/document-options.cjs");
const { createPageClients } = require("./live/webviews/page-client/clients.cjs");
const { createShownPages } = require("./live/webviews/shown-pages.cjs");
const { createGenerationClock } = require("./relay/generation-clock.cjs");
const { createStore } = require("./swap/kernel.cjs");

/** @typedef {import("./live/disposables.cjs").Disposable} Disposable */
/** What the swap message's key takes for the declared sources of a development page. */
const SOURCES_SUFFIX = "/csp";

/**
 * What the live API calls on the `vscode` module itself; every other property is forwarded untouched.
 * @typedef {object} VscodeModule
 * @property {new (callOnDispose: () => unknown) => Disposable} Disposable  VS Code's disposable class
 * @property {new () => import("vscode").EventEmitter<any>} EventEmitter  VS Code's event emitter class
 * @property {typeof import("vscode").ExtensionMode} [ExtensionMode]  VS Code's modes, which the context is given in
 * @property {Parameters<typeof createExtensionLookups>[0]["extensions"]} [extensions]  Whose lookups answer for the source
 * @property {{ executeCommand?: (...args: any[]) => unknown, [name: string]: unknown }} [commands]  Whose `setContext` is noted
 * @property {{
 *   registerWebviewViewProvider: import("./live/views.cjs").Register,
 *   registerCustomEditorProvider: import("./live/custom/custom-editors.cjs").Register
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
 * @param {Parameters<typeof createOrphanPanels>[0]["state"]} [parts.panelState]  Remembers the opened panels
 * @param {() => string | undefined} [parts.ownerOf]  The entrypoint the running code serves, outside its async context
 * @param {object} [parts.l10n]  Answers `vscode.l10n` in place of VS Code's, which never rereads its bundle
 * @param {(line: string) => void} [parts.note]  Says what a swap left pending
 * @param {import("./swap/kernel.cjs").Store} [parts.store]  That of the version this one takes over from
 * @param {(item: any) => any} [parts.treeItem]  What VS Code is given for a tree item
 * @param {() => unknown} [parts.manifest]  The extension's description now, which holds the views it contributes
 * @param {() => string | undefined} [parts.ownId]  The extension's id
 * @param {boolean} [parts.hasPageClient]  Whether pages take their new versions in place
 */
function createLiveApi(parts) {
  const { vscode, swapMessage, ownerOf, panelState, l10n, note, store = createStore(), treeItem } = parts;
  const { manifest = () => undefined, ownId = () => undefined } = parts;
  const generation = createGeneration({
    ...(ownerOf && {
      ownerOf
    }),
    store
  });
  const handles = createHandles({
    store,
    clock: createGenerationClock(store),
    currentScope: generation.currentScope,
    isEntered: generation.isEntered,
    resetContext: key => vscode.commands?.executeCommand?.(SET_CONTEXT, key, undefined)
  });
  const sources = `${swapMessage}${SOURCES_SUFFIX}`;
  const pages = createShownPages({
    note,
    store,
    sources,
    ...(parts.hasPageClient && {
      client: createPageClients({
        vscode,
        swapMessage,
        note,
        store
      })
    }),
    widen: createWidening({
      vscode,
      ownId
    }),
    links: createCommandLinks({
      vscode,
      swapMessage,
      note,
      store,
      shell: `<meta name="${sources}"`,
      optionsOf: webview => pages.readOptions(webview)
    })
  });
  const surfaces = createSurfaces({
    vscode,
    generation,
    swapMessage,
    store,
    pages
  });
  const views = lazily(() =>
    require("./live/views.cjs").createViewRegistrar({
      window: vscode.window,
      surfaces,
      store
    })
  );
  const storage = backupStorage(store);
  const customEditors = lazily(() =>
    require("./live/custom/custom-editors.cjs").createCustomEditorRegistrar({
      destination: backupDestination({
        vscode,
        storage
      }),
      vscode,
      generation,
      surfaces,
      owners: handles,
      note,
      store
    })
  );
  const insets = lazily(() =>
    require("./live/insets.cjs").createInsetKeeper({
      window: vscode.window,
      store,
      pages
    })
  );

  const panels = createOrphanPanels({
    window: vscode.window,
    state: panelState,
    store
  });

  const kept = createKept({
    vscode,
    generation,
    surfaces,
    createPanel: panels.overrides.createWebviewPanel,
    registerSerializer: panels.overrides.registerWebviewPanelSerializer,
    swapMessage,
    store,
    lasting: handles.lasting,
    ...(treeItem && {
      treeItem
    }),
    isContributed(viewId) {
      const description = Object(manifest());
      // With no description there is nothing to tell by
      return (
        description.contributes === undefined ||
        entriesAt({
          contributes: description.contributes,
          key: "views"
        }).some(view => view["id"] === viewId)
      );
    }
  });

  // Wrapped first, so the cached `window` wrapper is the one carrying the overrides. They take VS Code's own
  // parameters, since host modules call them as `window`'s functions
  generation.wrap({
    real: vscode.window,
    overrides: {
      registerWebviewViewProvider: (/** @type {Parameters<import("./live/views.cjs").Register>} */ ...args) =>
        views.get().registerWebviewViewProvider(...args),
      registerCustomEditorProvider: (
        /** @type {Parameters<import("./live/custom/custom-editors.cjs").Register>} */ ...args
      ) => customEditors.get().register(...args),
      ...kept.namespaces.window,
      ...store.escape({
        prefix: "api.window",
        functions: {
          /**
           * @param {any} editor
           * @param {...any} rest
           */
          createWebviewTextEditorInset: (editor, ...rest) => generation.adopt(insets.get().create(editor, ...rest))
        }
      })
    }
  });

  const modules = /** @type {Record<string, object | undefined>} */ (/** @type {unknown} */ (vscode));
  const { commands } = vscode;
  const execute =
    commands?.executeCommand &&
    generation.caller({
      real: commands,
      method: commands.executeCommand
    });
  const namespaces = {
    ...kept.namespaces,
    commands: {
      ...kept.namespaces.commands,
      ...(execute &&
        store.escape({
          prefix: "api.commands",
          functions: {
            /** @param {...unknown} args */
            executeCommand(...args) {
              handles.noteCommand(args);
              // Required at the call, so it is the one the plan was noted in
              return execute(...require("./companions/manifest/documented-ids.cjs").rewriteArguments(args));
            }
          }
        }))
    },
    ...(vscode.extensions && {
      extensions: createExtensionLookups({
        extensions: vscode.extensions,
        generation,
        store,
        manifest,
        ownId
      })
    })
  };
  for (const [name, overrides] of Object.entries(namespaces)) {
    const real = modules[name];
    if (real && name !== "window") {
      generation.wrap({
        real,
        overrides
      });
    }
  }

  const forward = createForward(store);
  const answers = store.escape({
    prefix: "api",
    functions: {
      // Classes, enums and `version` pass through untouched, so `new api.EventEmitter()` stays VS Code's own
      namespaced: (/** @type {unknown} */ value) => (isNamespace(value) ? generation.wrap({ real: value }) : value),
      untouched: (/** @type {unknown} */ value) => value
    }
  });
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
  /** @type {M & { readonly default: M }} */
  const api = root.proxy;
  const linkCommands = createLinkCommands({
    vscode,
    ownId,
    store
  });
  const markdown = /** @type {{ MarkdownString?: new (...args: any[]) => any }} */ (modules).MarkdownString;
  const markdownString = lazily(() =>
    require("./live/markdown-string.cjs").createMarkdownString({
      base: /** @type {NonNullable<typeof markdown>} */ (markdown),
      links: linkCommands
    })
  );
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
      ...developmentMode({
        vscode,
        context
      }),
      ...(subscriptions && {
        subscriptions
      })
    };
    return Object.keys(extra).length === 0
      ? wrapped
      : forward({
          real: wrapped,
          extra,
          answer: answers.untouched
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
   * Gives up every registration, for another extension to make the same ones. Open panels and pages stay.
   * @returns {{ errors: unknown[], openPages: number }} What the disposes threw, and how many pages stay behind
   */
  function releaseRegistrations() {
    const openPages = surfaces.openCount() + kept.openPanelCount();
    linkCommands.dispose();
    handles.dispose();
    return {
      errors: [...disposeGeneration(), ...surfaces.dispose(), ...kept.releaseRegistrations()],
      openPages
    };
  }

  return {
    releaseRegistrations,
    refreshTrees: kept.refreshTrees,
    api,
    /** VS Code's own, whose `Extension` class every extension reads `exports` through. */
    extensions: vscode.extensions,
    wrapContext,
    runInScope: generation.run,
    currentScope: generation.currentScope,
    disposeGeneration,
    handles,
    beginSwap: () => insets.get().beginSwap(),
    visibleViews: () => views.get().visibleViews(),
    openViews: () => views.get().openViews(),
    forgetViews: kept.forgetViews,
    adoptViews,
    closeOrphanPanels: panels.close,
    dispose
  };
}

module.exports = { createLiveApi };
