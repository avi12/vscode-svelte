// @ts-check
// Tree views stay registered across generations, so what the user expanded and selected stays; VS Code asks a relay,
// which passes everything to the newest data provider.
"use strict";
const { createKeptResources } = require("../resources.cjs");

/** @typedef {import("vscode").TreeDataProvider<any>} Provider */
/** @typedef {import("vscode").TreeDragAndDropController<any>} DragAndDrop */
/** @typedef {import("vscode").TreeViewOptions<any>} Options */
/** @typedef {import("../../disposables.cjs").Disposable} Disposable */

/** The fields of a tree view that the user sees. */
const VIEW_FIELDS = /** @type {const} */ (["title", "message", "description", "badge"]);

/** @param {new () => import("vscode").EventEmitter<any>} emitterClass */
function createRelay(emitterClass) {
  const changed = new emitterClass();
  /** @type {{ provider?: Provider, dragAndDrop?: DragAndDrop | undefined, subscription?: Disposable | undefined }} */
  const current = {};

  /** @type {Provider} */
  const provider = {
    onDidChangeTreeData: changed.event,
    getTreeItem: element => /** @type {Provider} */ (current.provider).getTreeItem(element),
    getChildren: element => current.provider?.getChildren(element),
    getParent: element => current.provider?.getParent?.(element),
    resolveTreeItem: (item, element, token) => current.provider?.resolveTreeItem?.(item, element, token) ?? item
  };

  /**
   * @param {Options} options  A generation's
   * @returns {Options} What VS Code is given
   */
  function relayed(options) {
    const { dragAndDropController } = options;
    return {
      ...options,
      treeDataProvider: provider,
      ...(dragAndDropController && {
        dragAndDropController: {
          dragMimeTypes: dragAndDropController.dragMimeTypes,
          dropMimeTypes: dragAndDropController.dropMimeTypes,
          handleDrag: (source, data, token) => current.dragAndDrop?.handleDrag?.(source, data, token),
          handleDrop: (target, data, token) => current.dragAndDrop?.handleDrop?.(target, data, token)
        }
      })
    };
  }

  /** @param {Options} options  The newest generation's */
  function bind({ treeDataProvider, dragAndDropController }) {
    current.dragAndDrop = dragAndDropController;

    if (current.provider === treeDataProvider) {
      return;
    }

    const isFirst = current.provider === undefined;
    current.subscription?.dispose();
    current.provider = treeDataProvider;
    current.subscription = treeDataProvider.onDidChangeTreeData?.(element => changed.fire(element));

    if (!isFirst) {
      changed.fire(undefined);
    }
  }

  return {
    relayed,
    bind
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
 * @param {object} parts
 * @param {Record<string, any>} parts.window  The real `vscode.window`
 * @param {new () => import("vscode").EventEmitter<any>} parts.emitterClass
 * @param {import("../../generation.cjs").Generation} parts.generation
 * @param {ReturnType<typeof import("../item-state.cjs").createItemStates>} parts.items
 */
function createTreeViews({ window, emitterClass, generation, items }) {
  const kept = createKeptResources({ scopeOf: generation.currentScope });
  /** @type {WeakMap<Disposable, ReturnType<typeof createRelay>>} */
  const relays = new WeakMap();

  /**
   * @param {object} parts
   * @param {"createTreeView" | "registerTreeDataProvider"} parts.method
   * @param {string} parts.viewId
   * @param {Options} parts.options
   */
  function claim({ method, viewId, options }) {
    const key = JSON.stringify([viewId, method, ...fixedOptions(options)]);
    // VS Code holds one registration per view id
    kept.discard(other => other !== key && JSON.parse(other)[0] === viewId);
    const view = kept.claim({
      key,
      create() {
        const relay = createRelay(emitterClass);
        relay.bind(options);
        const given = relay.relayed(options);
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
        relays.get(real)?.bind(options);
        items.adopt(real);
      }
    });
    // Wrapped, so that a generation's listeners on the view end with it
    return generation.wrap({ real: view });
  }

  return {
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
