// Tree views stay registered across generations, so what the user expanded and selected stays; VS Code asks a relay,
// which passes everything to the newest data provider.

import type {
  CancellationToken,
  DataTransfer,
  EventEmitter,
  TreeDataProvider,
  TreeDragAndDropController,
  TreeItem,
  TreeViewOptions
} from "vscode";

import type { Disposable } from "#runtime/live/generation/disposables.ts";
import { createForward } from "#runtime/live/generation/forward.ts";
import type { Forwarded } from "#runtime/live/generation/forward.ts";
import type { Generation } from "#runtime/live/generation/generation.ts";
import type { createItemStates } from "#runtime/live/kept/item-state.ts";
import type { Entry, Resource } from "#runtime/live/kept/resources.ts";
import { createKeptResources, required } from "#runtime/live/kept/resources.ts";
import { createStore } from "#runtime/swap/kernel.ts";
import type { Store } from "#runtime/swap/kernel.ts";

declare module "#runtime/swap/kept-states.ts" {
  interface KeptStates {
    treeViews: {
      entries: Set<Entry<Resource>>;
      relays: WeakMap<Disposable, Relay>;
    };
    "treeViews.standing": Map<
      string,
      {
        record: Forwarded;
        proxy: object;
      }
    >;
  }
}

type Provider = TreeDataProvider<unknown>;
type DragAndDrop = TreeDragAndDropController<unknown>;
type Options = TreeViewOptions<unknown>;

/** The fields of a tree view that the user sees. */
const VIEW_FIELDS = ["title", "message", "description", "badge"] as const;

/** What one relay passes things to. */
interface Relay {
  /** What VS Code listens to */
  changed: EventEmitter<unknown>;
  /** The newest generation's */
  provider?: Provider;
  /** The newest generation's */
  dragAndDrop?: DragAndDrop | undefined;
  /** To the newest provider's changes */
  subscription?: Disposable | undefined;
}

function createRelays({
  emitterClass,
  store,
  treeItem
}: {
  emitterClass: new () => EventEmitter<unknown>;
  store: Store;
  /** What VS Code is given for an item of the provider's */
  treeItem: (item: TreeItem) => TreeItem;
}) {
  const providers = store.facading({
    name: "tree.provider",
    call: {
      getTreeItem(relay: Relay, element: unknown) {
        if (!relay.provider) {
          throw new TypeError("No tree data provider is bound");
        }

        const item = relay.provider.getTreeItem(element);
        return "then" in item ? item.then(treeItem) : treeItem(item);
      },
      getChildren: (relay: Relay, element: unknown) => relay.provider?.getChildren(element),
      getParent: (relay: Relay, element: unknown) => relay.provider?.getParent?.(element),
      resolveTreeItem: (relay: Relay, item: TreeItem, element: unknown, token: CancellationToken) =>
        relay.provider?.resolveTreeItem?.(item, element, token) ?? item
    }
  });
  const controllers = store.facading({
    name: "tree.dragAndDrop",
    call: {
      handleDrag: (relay: Relay, source: readonly unknown[], data: DataTransfer, token: CancellationToken) =>
        relay.dragAndDrop?.handleDrag?.(source, data, token),
      handleDrop: (relay: Relay, target: unknown, data: DataTransfer, token: CancellationToken) =>
        relay.dragAndDrop?.handleDrop?.(target, data, token)
    }
  });
  const changing = store.delegating({
    name: "tree.changed",
    implementation: (relay: Relay, element: unknown) => relay.changed.fire(element)
  });

  return {
    create: () => ({ changed: new emitterClass() }),
    /**
     * Puts the relay in place of the extension's own provider and controller.
     * @param parts - A generation's options
     * @returns What VS Code is given
     */
    relayed({ relay, options }: { relay: Relay; options: Options }) {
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
    /**
     * Points the relay at the newest provider.
     * @param parts - The newest generation's options
     */
    bind({ relay, options: { treeDataProvider, dragAndDropController } }: { relay: Relay; options: Options }) {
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

/** What a view fixes when it is created; a change of it takes a new view. */
function fixedOptions({ treeDataProvider: _provider, dragAndDropController, ...options }: Options) {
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

/** Keeps tree views registered over a swap. */
export function createTreeViews(parts: {
  /** The real `vscode.window` */
  window: object;
  emitterClass: new () => EventEmitter<unknown>;
  generation: Generation;
  items: ReturnType<typeof createItemStates>;
  store?: Store;
  /** As the relays take it; the item itself unless given */
  treeItem?: (item: TreeItem) => TreeItem;
  /** Whether VS Code knows the view; true unless given */
  isContributed?: (viewId: string) => boolean;
}) {
  const { window, emitterClass, generation, items, store = createStore(), treeItem = item => item } = parts;
  const { isContributed = () => true } = parts;
  const { entries, relays } = store.state({
    name: "treeViews",
    create: () => ({
      entries: new Set<Entry<Resource>>(),
      relays: new WeakMap<Disposable, Relay>()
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
    create: () =>
      new Map<
        string,
        {
          record: Forwarded;
          proxy: ReturnType<typeof forward>;
        }
      >()
  });
  const { untouched } = store.escape({
    prefix: "treeViews.standing",
    functions: {
      untouched: (value: unknown) => value
    }
  });

  function standingFor({ id, view }: { id: string; view: object }) {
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

  function claim({
    method,
    viewId,
    options
  }: {
    method: "createTreeView" | "registerTreeDataProvider";
    viewId: string;
    options: Options;
  }) {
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
                item: required({
                  namespace: window,
                  name: method
                })(viewId, given),
                fields: VIEW_FIELDS
              })
            : required({
                namespace: window,
                name: method
              })(viewId, given.treeDataProvider);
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
      for (const { resource } of entries) {
        relays.get(resource)?.changed.fire(undefined);
      }
    },
    /**
     * Drops what is registered for the views, which VS Code contributed anew without a data provider.
     * @returns The entrypoints to run again, which register them anew
     */
    forget: (viewIds: string[]) => kept.forget(key => viewIds.includes(JSON.parse(key)[0])),
    createTreeView: (viewId: string, options: Options) =>
      claim({
        method: "createTreeView",
        viewId,
        options
      }),
    registerTreeDataProvider: (viewId: string, treeDataProvider: Provider) =>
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
