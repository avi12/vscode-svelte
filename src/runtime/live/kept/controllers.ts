// Test, comment, source control and notebook controllers, which stay across generations with what they hold: test items
// and runs, comment threads, the commit message and resource groups, the picked kernel.

import type { Disposable } from "#runtime/live/disposables.ts";
import type { Generation } from "#runtime/live/generation.ts";
import { createStore } from "#runtime/swap/kernel.ts";
import type { Store } from "#runtime/swap/kernel.ts";

import { createKeptResources } from "./resources.ts";

type Controller = Disposable & Record<string, any>;
/** A child a controller creates and the next generation takes over. */
interface Child {
  /** The controller's function that creates it */
  method: string;
  /** What a later generation asks for it by */
  keyOf: (args: any[]) => string;
  /** Applies the later request */
  adopt?: (child: any, args: any[]) => void;
  /** Whether one the new code does not create goes; a comment thread holds what users wrote */
  isDropped: boolean;
  /**
   * What of the controller VS Code reads only as it draws
   * the child; once it differs, a child asked for again is made anew
   */
  drawnWith?: (controller: Controller) => unknown;
}
interface Kind {
  /** Where the factory is, such as `tests` */
  namespace: string;
  /** Such as `createTestController` */
  factory: string;
  /** What cannot change after creation */
  keyOf: (args: any[]) => unknown[];
  /** Resets what the previous code set */
  adopt?: (controller: Controller, args: any[]) => void;
  /** What it creates that is kept */
  child?: Child;
}

/** `CommentThreadCollapsibleState.Expanded`. */
const EXPANDED = 1;

const KINDS: readonly Kind[] = [
  {
    namespace: "tests",
    factory: "createTestController",
    keyOf: ([id]) => [id],
    adopt(controller, [, label]) {
      Object.assign(controller, {
        label,
        refreshHandler: undefined,
        resolveHandler: undefined
      });
    }
  },
  {
    namespace: "comments",
    factory: "createCommentController",
    keyOf: args => args,
    // What the previous code set and the new one leaves alone must not stay
    adopt(controller) {
      if (controller["options"] !== undefined) {
        controller["options"] = undefined;
      }
    },
    child: {
      method: "createCommentThread",
      keyOf: ([uri, range]) => JSON.stringify([uri, range]),
      // The reply box's prompt and placeholder
      drawnWith: controller => controller["options"] ?? null,
      isDropped: false
    }
  },
  {
    namespace: "scm",
    factory: "createSourceControl",
    keyOf: args => args,
    child: {
      method: "createResourceGroup",
      keyOf: ([id]) => id,
      adopt(group, [, label]) {
        group.label = label;
      },
      isDropped: true
    }
  },
  {
    namespace: "notebooks",
    factory: "createNotebookController",
    keyOf: ([id, notebookType]) => [id, notebookType],
    adopt(controller, [, , label, handler]) {
      Object.assign(controller, {
        label,
        interruptHandler: undefined
      });

      if (handler) {
        controller["executeHandler"] = handler;
      }
    }
  }
];

/**
 *
 */
export function createControllers({
  vscode,
  generation,
  store = createStore(),
  overrides = {}
}: {
  /** The real module */
  vscode: Record<string, any>;
  generation: Generation;
  store?: Store;
  /**
   * More that a controller of a
   * namespace answers in place of VS Code's
   */
  overrides?: Record<string, (controller: any) => Record<string, Function>>;
}) {
  /** The kept children of each controller. */
  interface Family {
    scope: string | undefined;
    namespace: string;
    entries: Set<any>;
  }
  const { entries, families } = store.state({
    name: "controllers",
    create: () => ({
      entries: new Set<any>(),
      families: new Map() as Map<Controller, Family>
    })
  });
  const controllers = createKeptResources({
    scopeOf: generation.currentScope,
    store,
    entries
  });

  function childrenOf({ namespace, entries: children }: Family) {
    const child = KINDS.find(kind => kind.namespace === namespace)?.child as Child;
    return {
      child,
      kept: createKeptResources({
        scopeOf: () => undefined,
        store,
        entries: children
      })
    };
  }

  const createChild = store.delegating({
    name: "controllers.child",
    implementation({ controller, family }: { controller: Controller; family: Family }, ...args: any[]) {
      const { child, kept } = childrenOf(family);
      const place = child.keyOf(args);
      const drawn = child.drawnWith ? JSON.stringify([place, child.drawnWith(controller)]) : place;
      // An expanded thread may hold a reply being typed, so it is made anew only once it is collapsed
      const open = child.drawnWith
        ? [...family.entries].find(
            entry => !entry.isHeld && entry.resource.collapsibleState === EXPANDED && JSON.parse(entry.key)[0] === place
          )
        : undefined;
      const key = open?.key ?? drawn;
      if (child.drawnWith) {
        // `place` alone is the key of one an earlier runtime made
        kept.discard(other => other !== key && (other === place || JSON.parse(other)[0] === place));
      }

      return kept.claim({
        key,
        create: () => controller[child.method](...args),
        adopt: made => child.adopt?.(made, args)
      });
    }
  });

  /** What the extension gets: the controller, whose child factory hands over what an ended generation made. */
  function wrapped({
    controller,
    namespace,
    child
  }: {
    controller: Controller;
    namespace: string;
    child: Child | undefined;
  }) {
    if (!child) {
      const own = overrides[namespace]?.(controller);
      return generation.wrap({
        real: controller,
        ...(own && {
          overrides: own
        })
      });
    }

    const family = families.get(controller) ?? {
      scope: generation.currentScope(),
      namespace,
      entries: new Set()
    };
    families.set(controller, family);
    return generation.wrap({
      real: controller,
      overrides: {
        [child.method]: createChild({
          controller,
          family
        })
      }
    });
  }

  /** The functions that replace VS Code's, by namespace. */
  function factories() {
    const namespaces: Record<string, Record<string, (...args: any[]) => unknown>> = {};
    for (const { namespace, factory, keyOf, adopt, child } of KINDS) {
      const functions = (namespaces[namespace] ??= {});
      functions[factory] = (...args) => {
        const controller = controllers.claim({
          key: JSON.stringify([factory, ...keyOf(args)]),
          create: () => vscode[namespace][factory](...args),
          adopt: kept => adopt?.(kept as Controller, args)
        });
        return wrapped({
          controller: controller as Controller,
          namespace,
          child
        });
      };
    }
    return namespaces;
  }

  /** @param scope - The entrypoint whose generation ended, or every one */
  function release(scope?: string) {
    controllers.release(scope);
    for (const family of families.values()) {
      const isEnded = scope === undefined || family.scope === scope;
      if (isEnded) {
        childrenOf(family).kept.release();
      }
    }
  }

  return {
    factories: factories(),
    release,
    /** @returns What disposing what the new code did not create again threw */
    dropUnclaimed: () => [
      ...[...families.values()]
        .map(childrenOf)
        .flatMap(({ child, kept }) => (child.isDropped ? kept.dropUnclaimed() : [])),
      ...controllers.dropUnclaimed()
    ],
    dropAll: controllers.dropAll
  };
}
