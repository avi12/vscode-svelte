// @ts-check
// Tree views stay registered across generations, so what the user expanded and selected stays; VS Code asks a relay,
// which passes everything to the newest data provider.
"use strict";
const { createStore } = require("../../../swap/kernel.cjs");
const { createForward } = require("../../forward.cjs");
const { createKeptResources } = require("../resources.cjs");

/** @typedef {import("vscode").TreeDataProvider<any>} Provider */
/** @typedef {import("vscode").TreeDragAndDropController<any>} DragAndDrop */
/** @typedef {import("vscode").TreeViewOptions<any>} Options */
/** @typedef {import("../../disposables.cjs").Disposable} Disposable */

/** The fields of a tree view that the user sees. */
const VIEW_FIELDS = /** @type {const} */ (["title", "message", "description", "badge"]);

/**
 * What one relay passes things to.
 * @typedef {object} Relay
 * @property {import("vscode").EventEmitter<any>} changed  What VS Code listens to
 * @property {Provider} [provider]  The newest generation's
 * @property {DragAndDrop | undefined} [dragAndDrop]  The newest generation's
 * @property {Disposable | undefined} [subscription]  To the newest provider's changes
 */

/**
 * @param {object} parts
 * @param {new () => import("vscode").EventEmitter<any>} parts.emitterClass
 * @param {import("../../../swap/kernel.cjs").Store} parts.store
 * @param {(item: any) => any} parts.treeItem  What VS Code is given for an item of the provider's
 */
function createRelays({ emitterClass, store, treeItem }) {
  const providers = store.facading({
    name: "tree.provider",
    call: {
      getTreeItem(/** @type {Relay} */ relay, element) {
        const item = /** @type {Provider} */ (relay.provider).getTreeItem(element);
        return "then" in item ? item.then(treeItem) : treeItem(item);
      },
      getChildren: (/** @type {Relay} */ relay, element) => relay.provider?.getChildren(element),
      getParent: (/** @type {Relay} */ relay, element) => relay.provider?.getParent?.(element),
      resolveTreeItem: (/** @type {Relay} */ relay, item, element, token) =>
        relay.provider?.resolveTreeItem?.(item, element, token) ?? item
    }
  });
  const controllers = store.facading({
    name: "tree.dragAndDrop",
    call: {
      handleDrag: (/** @type {Relay} */ relay, source, data, token) =>
        relay.dragAndDrop?.handleDrag?.(source, data, token),
      handleDrop: (/** @type {Relay} */ relay, target, data, token) =>
        relay.dragAndDrop?.handleDrop?.(target, data, token)
    }
  });
  const changing = store.delegating({
    name: "tree.changed",
    implementation: (/** @type {Relay} */ relay, element) => relay.changed.fire(element)
  });

  return {
    /** @returns {Relay} */
    create: () => ({ changed: new emitterClass() }),
    /**
     * @param {{ relay: Relay, options: Options }} parts  A generation's options
     * @returns {Options} What VS Code is given
     */
    relayed({ relay, options }) {
      const { dragAndDropController } = options;
      return {
        ...options,
        treeDataProvider: Object.assign(providers(relay), { onDidChangeTreeData: relay.changed.event }),
        ...(dragAndDropController && {
          dragAndDropController: {
            dragMimeTypes: dragAndDropController.dragMimeTypes,
            dropMimeTypes: dragAndDropController.dropMimeTypes,
            ...controllers(relay)
          }
        })
      };
    },
    /** @param {{ relay: Relay, options: Options }} parts  The newest generation's options */
    bind({ relay, options: { treeDataProvider, dragAndDropController } }) {
      relay.dragAndDrop = dragAndDropController;

      if (relay.provider === treeDataProvider) {
        return;
      }

      const isFirst = relay.provider === undefined;
      relay.subscription?.dispose();
      relay.provider = treeDataProvider;
      relay.subscription = treeDataProvider.onDidChangeTreeData?.(changing(relay));

      if (!isFirst) {
        relay.changed.fire(undefined);
      }
    }
  };
}

/**
 * What a view fixes when it is created; a change of it takes a new view.
 * @param {Options} options
 */
function fixedOptions({ treeDataProvider: _provider, dragAndDropController, ...options }) {
  return [options, dragAndDropController?.dragMimeTypes, dragAndDropController?.dropMimeTypes];
}

/**
 * What the extension holds for a view VS Code does not know yet. Asking VS Code for it would only show the error "No
 * view is registered with id", so nothing is asked until the contribution is there.
 */
function pendingView() {
  function event() {
    return { dispose() {} };
  }
  return {
    visible: false,
    selection: [],
    onDidExpandElement: event,
    onDidCollapseElement: event,
    onDidChangeSelection: event,
    onDidChangeVisibility: event,
    onDidChangeCheckboxState: event,
    reveal: () => Promise.resolve(),
    dispose() {}
  };
}

/**
 * @param {object} parts
 * @param {Record<string, any>} parts.window  The real `vscode.window`
 * @param {new () => import("vscode").EventEmitter<any>} parts.emitterClass
 * @param {import("../../generation.cjs").Generation} parts.generation
 * @param {ReturnType<typeof import("../item-state.cjs").createItemStates>} parts.items
 * @param {import("../../../swap/kernel.cjs").Store} [parts.store]
 * @param {(item: any) => any} [parts.treeItem]  As the relays take it; the item itself unless given
 * @param {(viewId: string) => boolean} [parts.isContributed]  Whether VS Code knows the view; true unless given
 */
function createTreeViews(parts) {
  const { window, emitterClass, generation, items, store = createStore(), treeItem = item => item } = parts;
  const { isContributed = () => true } = parts;
  const { entries, relays } = store.state({
    name: "treeViews",
    create: () => ({
      entries: new Set(),
      relays: /** @type {WeakMap<Disposable, Relay>} */ (new WeakMap())
    })
  });
  const kept = createKeptResources({
    scopeOf: generation.currentScope,
    store,
    entries
  });
  const relaying = createRelays({
    emitterClass,
    store,
    treeItem
  });
  const forward = createForward(store);
  /** What the extension holds, by view id and method, which follows a view made anew. */
  const standing = store.state({
    name: "treeViews.standing",
    create: () => /** @type {Map<string, { record: any, proxy: any }>} */ (new Map())
  });
  const { untouched } = store.escape({
    prefix: "treeViews.standing",
    functions: {
      untouched: (/** @type {unknown} */ value) => value
    }
  });

  /** @param {{ id: string, view: object }} parts */
  function standingFor({ id, view }) {
    const real = generation.wrap({ real: view });
    const known = standing.get(id);
    if (known) {
      known.record.real = real;
      return known.proxy;
    }

    const record = {
      real,
      extra: {},
      answer: untouched
    };
    const proxy = forward(record);
    standing.set(id, {
      record,
      proxy
    });
    return proxy;
  }

  /**
   * @param {object} parts
   * @param {"createTreeView" | "registerTreeDataProvider"} parts.method
   * @param {string} parts.viewId
   * @param {Options} parts.options
   */
  function claim({ method, viewId, options }) {
    const isPending = !isContributed(viewId);
    const key = JSON.stringify([viewId, method, ...fixedOptions(options), ...(isPending ? ["pending"] : [])]);
    // VS Code holds one registration per view id
    kept.discard(other => other !== key && JSON.parse(other)[0] === viewId);
    const view = kept.claim({
      key,
      create() {
        if (isPending) {
          return items.track({
            item: pendingView(),
            fields: VIEW_FIELDS
          });
        }

        const relay = relaying.create();
        relaying.bind({
          relay,
          options
        });
        const given = relaying.relayed({
          relay,
          options
        });
        const created =
          method === "createTreeView"
            ? items.track({
                item: window["createTreeView"](viewId, given),
                fields: VIEW_FIELDS
              })
            : window["registerTreeDataProvider"](viewId, given.treeDataProvider);
        relays.set(created, relay);
        return created;
      },
      adopt(real) {
        const relay = relays.get(real);
        if (relay) {
          relaying.bind({
            relay,
            options
          });
        }

        items.adopt(real);
      }
    });
    // Wrapped, so that a generation's listeners on the view end with it
    return standingFor({
      id: JSON.stringify([viewId, method]),
      view
    });
  }

  return {
    /** Has VS Code ask for every item again. */
    refresh() {
      for (const { resource } of /** @type {Set<{ resource: Disposable }>} */ (entries)) {
        relays.get(resource)?.changed.fire(undefined);
      }
    },
    /**
     * Drops what is registered for the views, which VS Code contributed anew without a data provider.
     * @param {string[]} viewIds
     * @returns {string[]} The entrypoints to run again, which register them anew
     */
    forget: viewIds => kept.forget(key => viewIds.includes(JSON.parse(key)[0])),
    /**
     * @param {string} viewId
     * @param {Options} options
     */
    createTreeView: (viewId, options) =>
      claim({
        method: "createTreeView",
        viewId,
        options
      }),
    /**
     * @param {string} viewId
     * @param {Provider} treeDataProvider
     */
    registerTreeDataProvider: (viewId, treeDataProvider) =>
      claim({
        method: "registerTreeDataProvider",
        viewId,
        options: {
          treeDataProvider
        }
      }),
    release: kept.release,
    dropUnclaimed: kept.dropUnclaimed,
    dropAll: kept.dropAll
  };
}

module.exports = { createTreeViews };
