// The `window` and `languages` functions whose results outlive generations, and what ends them.

import type { EventEmitter, TreeItem, WebviewPanelSerializer } from "vscode";

import { disposeAll } from "#runtime/live/generation/disposables.ts";
import type { Generation } from "#runtime/live/generation/generation.ts";
import type { Surfaces } from "#runtime/live/surfaces/surfaces.ts";
import { createStore } from "#runtime/swap/kernel.ts";
import type { Store } from "#runtime/swap/kernel.ts";

import { isCommands } from "./api-guards.ts";
import { createControllers } from "./controllers.ts";
import { createItemStates, LANGUAGE_STATUS_FIELDS, STATUS_BAR_FIELDS } from "./item-state.ts";
import { createCommandRuns } from "./opened/command-runs.ts";
import { DEFINED_BOX } from "./opened/defined-box.ts";
import type { BoxKind } from "./opened/defined-box.ts";
import { createPrompts } from "./opened/prompts.ts";
import { createQuickInputs } from "./opened/quick-inputs.ts";
import { createOutputChannels } from "./output-channels.ts";
import { createPtyRelays } from "./pty-relay.ts";
import type { Lasting, Relay } from "./pty-relay.ts";
import { createKeptResources, required } from "./resources.ts";
import type { Entry, Resource } from "./resources.ts";
import { createTerminals } from "./terminals.ts";
import { createTestRuns } from "./test-runs.ts";
import { createPageStateReader } from "./views/page-state.ts";
import { createPanels } from "./views/panels.ts";
import { createTreeViews } from "./views/tree-views.ts";

declare module "#runtime/swap/kept-states.ts" {
  interface KeptStates {
    kept: {
      relays: WeakMap<Resource, Relay>;
      entries: Record<
        "terminals" | "collections" | "statusBarItems" | "languageStatusItems" | "decorationTypes",
        Set<Kept>
      >;
    };
  }
}

type Kept = Entry<Resource>;

/** What is kept of the real `vscode.window`. */
export interface KeptWindow {
  /** VS Code's `createOutputChannel` */
  createOutputChannel: Parameters<typeof createOutputChannels>[0]["window"]["createOutputChannel"];
  /** VS Code's `createTerminal` */
  createTerminal?(...args: unknown[]): unknown;
  /** VS Code's `createStatusBarItem` */
  createStatusBarItem?(...args: unknown[]): unknown;
  /** VS Code's `createTextEditorDecorationType` */
  createTextEditorDecorationType?(...args: unknown[]): unknown;
  /** VS Code's `createQuickPick` */
  createQuickPick?(...args: unknown[]): unknown;
  /** VS Code's `createInputBox` */
  createInputBox?(...args: unknown[]): unknown;
}

/** What is kept of the real `vscode` module. */
interface KeptVscode extends Record<"EventEmitter", new () => EventEmitter<unknown>> {
  window: KeptWindow;
  commands?: object;
  languages?: object;
}

/** Everything the extension creates that stays on screen over a swap. */
export function createKept(parts: {
  /** The real module */
  vscode: KeptVscode;
  generation: Generation;
  surfaces: Surfaces;
  createPanel: Parameters<typeof createPanels>[0]["createPanel"];
  registerSerializer(viewType: string, serializer: WebviewPanelSerializer): unknown;
  /** Keys what a swap says to a page */
  swapMessage: string;
  /** Runs what outlives its generation */
  lasting: Lasting;
  store?: Store;
  /** What VS Code is given for a tree item */
  treeItem?: (item: TreeItem) => TreeItem;
  /** Whether VS Code knows a tree view */
  isContributed?: (viewId: string) => boolean;
}) {
  const { vscode, generation, surfaces, createPanel, registerSerializer, swapMessage, store = createStore() } = parts;
  const { treeItem, lasting, isContributed } = parts;
  const { window, languages = {}, commands, EventEmitter: emitterClass } = vscode;
  const scopeOf = generation.currentScope;
  const channels = createOutputChannels({
    window,
    generation,
    store
  });
  const commandRuns = createCommandRuns({
    commands: isCommands(commands) ? commands : undefined,
    generation,
    store
  });
  const boxes = createQuickInputs({
    commandRuns,
    generation,
    store
  });
  const panels = createPanels({
    createPanel,
    surfaces,
    generation,
    commandRuns,
    readPageState: createPageStateReader(swapMessage),
    store
  });
  const prompts = createPrompts({
    vscode,
    commandRuns,
    generation,
    store
  });
  const testRuns = createTestRuns({
    vscode,
    generation,
    store
  });
  const controllers = createControllers({
    vscode,
    generation,
    store,
    overrides: {
      tests: testRuns.overridesFor
    }
  });
  const items = createItemStates(store);
  const treeViews = createTreeViews({
    window,
    emitterClass,
    generation,
    items,
    store,
    ...(treeItem && {
      treeItem
    }),
    ...(isContributed && {
      isContributed
    })
  });
  const ptys = createPtyRelays({
    emitterClass,
    store,
    lasting
  });
  const { relays, entries } = store.state({
    name: "kept",
    create: () => ({
      /** The pseudoterminal each terminal runs. */
      relays: new WeakMap<Resource, Relay>(),
      entries: {
        terminals: new Set<Kept>(),
        collections: new Set<Kept>(),
        statusBarItems: new Set<Kept>(),
        languageStatusItems: new Set<Kept>(),
        decorationTypes: new Set<Kept>()
      }
    })
  });

  function keptAs(name: keyof typeof entries) {
    return createKeptResources({
      scopeOf,
      store,
      entries: entries[name]
    });
  }
  const terminals = createTerminals({
    window,
    ptys,
    relays,
    scopeOf,
    store,
    entries: entries.terminals
  });
  /** Disposed once a swap is over and the new generation did not ask for them. */
  const redrawn = {
    collections: keptAs("collections"),
    statusBarItems: keptAs("statusBarItems"),
    languageStatusItems: keptAs("languageStatusItems"),
    decorationTypes: keptAs("decorationTypes")
  };

  function keyOf(...parts: unknown[]) {
    return JSON.stringify(parts);
  }

  /** What replaces VS Code's own functions, by namespace. */
  const replaced = {
    commands: {
      registerCommand: commandRuns.registerCommand
    },
    window: {
      ...prompts.functions,
      createWebviewPanel: panels.create,
      registerWebviewPanelSerializer(viewType: string, serializer: WebviewPanelSerializer) {
        panels.remember({
          viewType,
          serializer
        });
        return generation.adopt(registerSerializer(viewType, serializer));
      },
      createTreeView: treeViews.createTreeView,
      registerTreeDataProvider: treeViews.registerTreeDataProvider,
      /**
       * Shows a message in the status bar.
       * @param args - A message that hides itself keeps its time; one that does not ends with its code
       */
      setStatusBarMessage(...args: unknown[]) {
        const message = required({
          namespace: window,
          name: "setStatusBarMessage"
        })(...args);
        return args.length > 1 ? message : generation.adopt(message);
      },
      createOutputChannel: channels.createOutputChannel,
      createTerminal: (...args: unknown[]) => terminals.create(args),
      createStatusBarItem: (...args: unknown[]) =>
        redrawn.statusBarItems.claim({
          // Its id, alignment and priority, none of which can change later
          key: keyOf(args[0], args[1], args[2]),
          create: () =>
            items.track({
              item: required({
                namespace: window,
                name: "createStatusBarItem"
              })(...args),
              fields: STATUS_BAR_FIELDS
            }),
          adopt: items.adopt
        }),
      createTextEditorDecorationType: (options: unknown) =>
        redrawn.decorationTypes.claim({
          key: keyOf(options),
          create: () =>
            required({
              namespace: window,
              name: "createTextEditorDecorationType"
            })(options)
        }),
      [DEFINED_BOX]: (kind: BoxKind) =>
        boxes.openDefined({
          kind,
          create: () =>
            required({
              namespace: window,
              name: kind
            })()
        }),
      createQuickPick: () =>
        boxes.open(
          required({
            namespace: window,
            name: "createQuickPick"
          })()
        ),
      createInputBox: () =>
        boxes.open(
          required({
            namespace: window,
            name: "createInputBox"
          })()
        )
    },
    languages: {
      createDiagnosticCollection: (name?: string) =>
        redrawn.collections.claim({
          key: keyOf(name),
          create: () =>
            required({
              namespace: languages,
              name: "createDiagnosticCollection"
            })(name)
        }),
      createLanguageStatusItem: (id: string, selector: unknown) =>
        redrawn.languageStatusItems.claim({
          key: id,
          create: () =>
            items.track({
              item: required({
                namespace: languages,
                name: "createLanguageStatusItem"
              })(id, selector),
              fields: LANGUAGE_STATUS_FIELDS
            }),
          adopt(item) {
            items.adopt(item);
            Object.assign(item, {
              selector
            });
          }
        })
    }
  };

  function escaped<Functions extends object>({ name, functions }: { name: string; functions: Functions }) {
    return store.escape({
      prefix: `kept.${name}`,
      functions
    });
  }

  const namespaces = {
    ...Object.fromEntries(
      Object.entries(controllers.factories).map(([name, functions]) => [
        name,
        escaped({
          name,
          functions
        })
      ])
    ),
    commands: escaped({
      name: "commands",
      functions: replaced.commands
    }),
    window: escaped({
      name: "window",
      functions: replaced.window
    }),
    languages: escaped({
      name: "languages",
      functions: replaced.languages
    })
  };

  /**
   * Leaves what ended code held for the next generation.
   * @param scope - The entrypoint whose generation ended, or every one
   */
  function release(scope?: string) {
    for (const kind of [
      terminals.resources,
      commandRuns,
      prompts,
      testRuns,
      boxes,
      panels,
      treeViews,
      controllers,
      ...Object.values(redrawn)
    ]) {
      kind.release(scope);
    }
    items.beginSwap();
  }

  /**
   * Once the new generations are set up.
   * @returns What disposing what they did not ask for again, or bringing back what was open, threw
   */
  function endSwap() {
    const dropped = [controllers, treeViews, ...Object.values(redrawn)].flatMap(kind => kind.dropUnclaimed());
    const errors = [...dropped, ...panels.restore(), ...boxes.reopen(), ...prompts.reopen(), ...testRuns.rerun()];
    // Last, so that what a panel or box brought back is set up too
    items.endSwap();
    return errors;
  }

  /**
   * Disposes everything but the terminals.
   * @returns What disposing it threw
   */
  function dispose() {
    return [
      ...disposeAll(channels.release()),
      ...[prompts, boxes, panels, controllers, treeViews, ...Object.values(redrawn)].flatMap(kind => kind.dropAll())
    ];
  }

  /**
   * Disposes what VS Code holds by the extension's ids; nothing the user has open closes.
   * @returns What disposing it threw
   */
  function releaseRegistrations() {
    return [controllers, treeViews, ...Object.values(redrawn)].flatMap(kind => kind.dropAll());
  }

  return {
    releaseRegistrations,
    refreshTrees: treeViews.refresh,
    openPanelCount: panels.openCount,
    forgetViews: treeViews.forget,
    namespaces,
    release,
    readPageStates: panels.readPageStates,
    endSwap,
    dispose
  };
}
