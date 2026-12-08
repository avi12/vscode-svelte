// @ts-check
// The `window` and `languages` functions whose results outlive generations, and what ends them.
"use strict";
const { createStore } = require("../../swap/kernel.cjs");
const { disposeAll } = require("../disposables.cjs");
const { createControllers } = require("./controllers.cjs");
const { createItemStates } = require("./item-state.cjs");
const { terminalKey } = require("./keys.cjs");
const { createOutputChannels } = require("./output-channels.cjs");
const { createPtyRelays } = require("./pty-relay.cjs");
const { createCommandRuns } = require("./opened/command-runs.cjs");
const { DEFINED_BOX } = require("./opened/defined-box.cjs");
const { createQuickInputs } = require("./opened/quick-inputs.cjs");
const { createKeptResources } = require("./resources.cjs");
const { createPageStateReader } = require("./views/page-state.cjs");
const { createPanels } = require("./views/panels.cjs");
const { createTreeViews } = require("./views/tree-views.cjs");

/** @typedef {import("../disposables.cjs").Disposable} Disposable */
/** @typedef {Disposable & { exitStatus?: unknown, selector?: unknown }} Resource */
/** @typedef {(...args: any[]) => Resource} Create */

/** What the user sees of each kind of status item. */
const STATUS_BAR_FIELDS = /** @type {const} */ ([
  "name",
  "text",
  "tooltip",
  "command",
  "color",
  "backgroundColor",
  "accessibilityInformation"
]);
const LANGUAGE_STATUS_FIELDS = /** @type {const} */ ([
  "name",
  "text",
  "detail",
  "severity",
  "command",
  "busy",
  "accessibilityInformation"
]);
/**
 * @typedef {object} KeptWindow
 * @property {Parameters<typeof createOutputChannels>[0]["window"]["createOutputChannel"]} createOutputChannel  VS Code's `createOutputChannel`
 * @property {Create} [createTerminal]  VS Code's `createTerminal`
 * @property {Create} [createStatusBarItem]  VS Code's `createStatusBarItem`
 * @property {Create} [createTextEditorDecorationType]  VS Code's `createTextEditorDecorationType`
 * @property {Create} [createQuickPick]  VS Code's `createQuickPick`
 * @property {Create} [createInputBox]  VS Code's `createInputBox`
 */
/**
 * @typedef {object} KeptLanguages
 * @property {Create} [createDiagnosticCollection]  VS Code's `createDiagnosticCollection`
 * @property {Create} [createLanguageStatusItem]  VS Code's `createLanguageStatusItem`
 */

/**
 * @param {object} parts
 * @param {Record<string, any> & { window: KeptWindow }} parts.vscode  The real module
 * @param {import("../generation.cjs").Generation} parts.generation
 * @param {import("../surfaces.cjs").Surfaces} parts.surfaces
 * @param {Parameters<typeof createPanels>[0]["createPanel"]} parts.createPanel
 * @param {(viewType: string, serializer: any) => unknown} parts.registerSerializer
 * @param {string} parts.swapMessage  Keys what a swap says to a page
 * @param {import("./pty-relay.cjs").Lasting} parts.lasting  Runs what outlives its generation
 * @param {import("../../swap/kernel.cjs").Store} [parts.store]
 * @param {(item: any) => any} [parts.treeItem]  What VS Code is given for a tree item
 * @param {(viewId: string) => boolean} [parts.isContributed]  Whether VS Code knows a tree view
 */
function createKept(parts) {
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
    commands,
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
  const controllers = createControllers({
    vscode,
    generation,
    store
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
      relays: /** @type {WeakMap<Resource, import("./pty-relay.cjs").Relay>} */ (new WeakMap()),
      entries: {
        terminals: new Set(),
        collections: new Set(),
        statusBarItems: new Set(),
        languageStatusItems: new Set(),
        decorationTypes: new Set()
      }
    })
  });
  /** @param {keyof typeof entries} name */
  function keptAs(name) {
    return createKeptResources({
      scopeOf,
      store,
      entries: entries[name]
    });
  }
  /** Never disposed for the extension: the user may be using them. */
  const terminals = createKeptResources({
    scopeOf,
    isGone: (/** @type {Resource} */ terminal) => terminal.exitStatus !== undefined,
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

  /** @param {unknown[]} parts */
  function keyOf(...parts) {
    return JSON.stringify(parts);
  }

  /**
   * The real function, run on its own namespace.
   * @template {object} N
   * @param {{ namespace: N, name: keyof N }} parts
   * @returns {Create}
   */
  function required({ namespace, name }) {
    const create = namespace[name];
    if (typeof create !== "function") {
      throw new TypeError(`This VS Code does not offer ${String(name)}`);
    }

    return create.bind(namespace);
  }

  /**
   * `window.createTerminal`, with a pseudoterminal behind a relay.
   * @param {any[]} args
   */
  function createTerminal(args) {
    const pty = /** @type {import("vscode").Pseudoterminal | undefined} */ (args[0]?.pty);
    return terminals.claim({
      key: terminalKey(args),
      create() {
        if (!pty) {
          return required({
            namespace: window,
            name: "createTerminal"
          })(...args);
        }

        const relayed = ptys.create(pty);
        const terminal = required({
          namespace: window,
          name: "createTerminal"
        })({
          ...args[0],
          pty: relayed.pty
        });
        relays.set(terminal, relayed.relay);
        return terminal;
      },
      adopt(terminal) {
        const relay = relays.get(terminal);
        const isRelayed = pty && relay;
        if (isRelayed) {
          ptys.swap({
            relay,
            next: pty
          });
        }
      }
    });
  }

  /** What replaces VS Code's own functions, by namespace. */
  const replaced = {
    ...controllers.factories,
    commands: {
      registerCommand: commandRuns.registerCommand
    },
    window: {
      createWebviewPanel: panels.create,
      /**
       * @param {string} viewType
       * @param {any} serializer
       */
      registerWebviewPanelSerializer(viewType, serializer) {
        panels.remember({
          viewType,
          serializer
        });
        return generation.adopt(registerSerializer(viewType, serializer));
      },
      createTreeView: treeViews.createTreeView,
      registerTreeDataProvider: treeViews.registerTreeDataProvider,
      /** @param {...any} args  A message that hides itself keeps its time; one that does not ends with its code */
      setStatusBarMessage(...args) {
        const message = /** @type {any} */ (window).setStatusBarMessage(...args);
        return args.length > 1 ? message : generation.adopt(message);
      },
      createOutputChannel: channels.createOutputChannel,
      /** @param {...any} args */
      createTerminal: (...args) => createTerminal(args),
      /** @param {...any} args */
      createStatusBarItem: (...args) =>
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
      /** @param {any} options */
      createTextEditorDecorationType: options =>
        redrawn.decorationTypes.claim({
          key: keyOf(options),
          create: () =>
            required({
              namespace: window,
              name: "createTextEditorDecorationType"
            })(options)
        }),
      /** @param {import("./opened/defined-box.cjs").BoxKind} kind */
      [DEFINED_BOX]: kind =>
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
      /** @param {string} [name] */
      createDiagnosticCollection: name =>
        redrawn.collections.claim({
          key: keyOf(name),
          create: () =>
            required({
              namespace: languages,
              name: "createDiagnosticCollection"
            })(name)
        }),
      /**
       * @param {string} id
       * @param {unknown} selector
       */
      createLanguageStatusItem: (id, selector) =>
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

  const namespaces = /** @type {typeof replaced} */ (
    Object.fromEntries(
      Object.entries(replaced).map(([name, functions]) => [
        name,
        store.escape({
          prefix: `kept.${name}`,
          functions
        })
      ])
    )
  );

  /** @param {string} [scope]  The entrypoint whose generation ended, or every one */
  function release(scope) {
    for (const kind of [terminals, commandRuns, boxes, panels, treeViews, controllers, ...Object.values(redrawn)]) {
      kind.release(scope);
    }
    items.beginSwap();
  }

  /**
   * Once the new generations are set up.
   * @returns {unknown[]} What disposing what they did not ask for again, or bringing back what was open, threw
   */
  function endSwap() {
    const dropped = [controllers, treeViews, ...Object.values(redrawn)].flatMap(kind => kind.dropUnclaimed());
    const errors = [...dropped, ...panels.restore(), ...boxes.reopen()];
    // Last, so that what a panel or box brought back is set up too
    items.endSwap();
    return errors;
  }

  /** @returns {unknown[]} What disposing everything but the terminals threw */
  function dispose() {
    return [
      ...disposeAll(channels.release()),
      ...[boxes, panels, controllers, treeViews, ...Object.values(redrawn)].flatMap(kind => kind.dropAll())
    ];
  }

  /** @returns {unknown[]} What disposing what VS Code holds by the extension's ids threw; nothing the user has open closes */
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

module.exports = { createKept };
