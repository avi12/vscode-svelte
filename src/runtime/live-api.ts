// The `vscode` module as a live-developed extension's host modules see it. Every edit re-runs an entrypoint's
// `activate` as a new generation, so this records each disposable that creates and disposes them when its next
// generation takes over. What is on screen is kept instead: webview views and custom editors stay registered once and
// are resolved again by the new generation's provider (their pages keep their state), and `live/kept/` keeps the rest.
// Making the API loads none of those modules (`live/lazy/parts.cjs`): each is required, so at its current version,
// when first touched.

import type { EventEmitter, ExtensionMode } from "vscode";

import type { Register as customEditorsRegister } from "./live/custom/custom-editors.ts";
import type { Disposable } from "./live/disposables.ts";
import type * as forwardTypes from "./live/forward.ts";
import type { Forwarded } from "./live/forward.ts";
import type * as invocationsTypes from "./live/invocations.ts";
import type { KeptWindow } from "./live/kept/index.ts";
import { deferred, lazily } from "./live/lazy/lazy.ts";
import { createLazyParts } from "./live/lazy/parts.ts";
import type * as markdownStringTypes from "./live/markdown-string.ts";
import type { PanelWindow, createOrphanPanels } from "./live/orphan-panels.ts";
import type { Register } from "./live/views.ts";
import { createStore } from "./swap/kernel.ts";
import type { Store } from "./swap/kernel.ts";

function forwardModule(): typeof forwardTypes {
  return require("./live/forward.ts");
}

function markdownStringModule(): typeof markdownStringTypes {
  return require("./live/markdown-string.ts");
}

function invocationsModule(): typeof invocationsTypes {
  return require("./live/invocations.ts");
}
/** What the live API calls on the `vscode` module itself; every other property is forwarded untouched. */
export interface VscodeModule {
  /** VS Code's disposable class */
  Disposable: new (callOnDispose: () => unknown) => Disposable;
  /** VS Code's event emitter class */
  EventEmitter: new () => EventEmitter<any>;
  /** VS Code's modes, which the context is given in */
  ExtensionMode?: typeof ExtensionMode;
  /** Whose lookups answer for the source */
  extensions?: {
    getExtension: (...args: any[]) => any;
    all: readonly any[];
  };
  /** Whose `setContext` is noted */
  commands?: {
    executeCommand?: (...args: any[]) => unknown;
    [name: string]: unknown;
  };
  /**
   * The
   * namespace whose views, editors and kept resources outlive generations
   */
  window: {
    registerWebviewViewProvider: Register;
    registerCustomEditorProvider: customEditorsRegister;
    withProgress?: (...args: any[]) => any;
  } & KeptWindow &
    Partial<PanelWindow>;
}
/**
 * Wraps the `vscode` module so each generation of a live-developed extension can be disposed as a whole, while its
 * webview views, custom editors and on-screen resources live on into the next one.
 */
export function createLiveApi<M extends VscodeModule>(parts: {
  /** The real module */
  vscode: M;
  /**
   * Keys the message posted to a kept webview's page once the new generation has
   * adopted it
   */
  swapMessage: string;
  /** Remembers the opened panels */
  panelState?: Parameters<typeof createOrphanPanels>[0]["state"];
  /** The entrypoint the running code serves, outside its async context */
  ownerOf?: () => string | undefined;
  /** Answers `vscode.l10n` in place of VS Code's, which never rereads its bundle */
  l10n?: object;
  /** Says what a swap left pending */
  note?: ((line: string) => void) | undefined;
  /** That of the version this one takes over from */
  store?: Store;
  /** What VS Code is given for a tree item */
  treeItem?: (item: any) => any;
  /** The extension's description now, which holds the views it contributes */
  manifest?: () => unknown;
  /** The extension's id */
  ownId?: () => string | undefined;
  /** Whether pages take their new versions in place */
  hasPageClient?: boolean;
}) {
  const { vscode, swapMessage, ownerOf, panelState, l10n, note, store = createStore(), treeItem } = parts;
  const { manifest = () => undefined, ownId = () => undefined } = parts;
  const {
    generation,
    handles,
    operations,
    surfaces,
    storage,
    panels,
    linkCommands,
    kept,
    views,
    customEditors,
    insets
  } = createLazyParts({
    vscode,
    swapMessage,
    store,
    ownerOf,
    panelState,
    note,
    treeItem,
    manifest,
    ownId,
    hasPageClient: parts.hasPageClient
  });

  const modules = vscode as unknown as Record<string, object | undefined>;
  /** Built at the first touch, with the forward and answers of the version then current. */
  const forwarding = lazily(() => {
    const { createForward, isNamespace } = forwardModule();
    const answers = store.escape({
      prefix: "api",
      functions: {
        // Classes, enums and `version` pass through untouched, so `new api.EventEmitter()` stays VS Code's own
        namespaced: (value: unknown) => (isNamespace(value) ? generation.wrap({ real: value }) : value),
        untouched: (value: unknown) => value
      }
    });
    return {
      forward: createForward(store),
      answers
    };
  });
  const markdown = (modules as { MarkdownString?: new (...args: any[]) => any }).MarkdownString;
  const markdownString = lazily(() =>
    markdownStringModule().createMarkdownString({
      base: markdown as NonNullable<typeof markdown>,
      links: linkCommands
    })
  );

  /** The one `api` object of the store, which every version's shell resolves to. */
  const shell = store.state({
    name: "api.shell",
    create() {
      const holder = {
        resolve: (() => undefined) as () => any
      };
      return {
        holder,
        proxy: deferred({
          get: () => holder.resolve()
        })
      };
    }
  });

  const api: M & { readonly default: M } = shell.proxy;
  shell.holder.resolve = lazily(() => {
    const { forward, answers } = forwarding.get();
    const root = store.state({
      name: "api",
      create() {
        const record: Forwarded = {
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
      // The library's `runDetached` and `holdResource` read their registry here
      [invocationsModule().OPERATIONS_MEMBER]: operations,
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
   */
  function wrapContext<C extends object>({ context, subscriptions }: { context: C; subscriptions?: unknown[] }) {
    storage.uri = Object(context).globalStorageUri ?? storage.uri;
    const wrapped = generation.wrap({ real: context });
    const extra = {
      ...require("./live/extensions/own.ts").developmentMode({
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
   * @returns The errors the disposes threw
   */
  function disposeGeneration(scope?: string) {
    const errors = generation.dispose(scope);
    // After, so that the disposes of this generation, its own included, are the ones withdrawn
    kept.release(scope);
    return errors;
  }

  /**
   * After a new generation's `activate`: resolves every open kept view and custom editor with the provider now
   * registered for its type, then tells its page the swap happened. What it did not ask for again is disposed, except
   * terminals, panels and comment threads; boxes it disposed come back.
   * @returns What failed to move to the new generation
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
   * @returns The errors the disposes threw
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
   * @returns What the disposes threw, and how many pages stay behind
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
      runInScope: (parts => generation.run(parts)) as typeof generation.run,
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
    operations,
    beginSwap: () => insets.get().beginSwap(),
    visibleViews: () => views.get().visibleViews(),
    forgetViews: (...args: Parameters<typeof kept.forgetViews>) => kept.forgetViews(...args),
    adoptViews,
    closeOrphanPanels: () => panels.close(),
    dispose
  };
}
