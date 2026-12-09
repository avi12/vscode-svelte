// @ts-check
// Test, comment, source control and notebook controllers, which stay across generations with what they hold: test items
// and runs, comment threads, the commit message and resource groups, the picked kernel.
"use strict";
const { createStore } = require("../../swap/kernel.cjs");
const { createKeptResources } = require("./resources.cjs");

/** @typedef {import("../disposables.cjs").Disposable & Record<string, any>} Controller */
/**
 * A child a controller creates and the next generation takes over.
 * @typedef {object} Child
 * @property {string} method  The controller's function that creates it
 * @property {(args: any[]) => string} keyOf  What a later generation asks for it by
 * @property {(child: any, args: any[]) => void} [adopt]  Applies the later request
 * @property {boolean} isDropped  Whether one the new code does not create goes; a comment thread holds what users wrote
 * @property {(controller: Controller) => unknown} [drawnWith]  What of the controller VS Code reads only as it draws
 *   the child; once it differs, a child asked for again is made anew
 */
/**
 * @typedef {object} Kind
 * @property {string} namespace  Where the factory is, such as `tests`
 * @property {string} factory  Such as `createTestController`
 * @property {(args: any[]) => unknown[]} keyOf  What cannot change after creation
 * @property {(controller: Controller, args: any[]) => void} [adopt]  Resets what the previous code set
 * @property {Child} [child]  What it creates that is kept
 */

/** `CommentThreadCollapsibleState.Expanded`. */
const EXPANDED = 1;

/** @type {readonly Kind[]} */
const KINDS = [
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
 * @param {object} parts
 * @param {Record<string, any>} parts.vscode  The real module
 * @param {import("../generation.cjs").Generation} parts.generation
 * @param {import("../../swap/kernel.cjs").Store} [parts.store]
 * @param {Record<string, (controller: any) => Record<string, Function>>} [parts.overrides]  More that a controller of a
 *   namespace answers in place of VS Code's
 */
function createControllers({ vscode, generation, store = createStore(), overrides = {} }) {
  /**
   * The kept children of each controller.
   * @typedef {{ scope: string | undefined, namespace: string, entries: Set<any> }} Family
   */
  const { entries, families } = store.state({
    name: "controllers",
    create: () => ({
      entries: new Set(),
      families: /** @type {Map<Controller, Family>} */ (new Map())
    })
  });
  const controllers = createKeptResources({
    scopeOf: generation.currentScope,
    store,
    entries
  });

  /** @param {Family} family */
  function childrenOf({ namespace, entries: children }) {
    const child = /** @type {Child} */ (KINDS.find(kind => kind.namespace === namespace)?.child);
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
    implementation(
      /** @type {{ controller: Controller, family: Family }} */ { controller, family },
      /** @type {any[]} */ ...args
    ) {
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

  /**
   * What the extension gets: the controller, whose child factory hands over what an ended generation made.
   * @param {{ controller: Controller, namespace: string, child: Child | undefined }} parts
   */
  function wrapped({ controller, namespace, child }) {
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
    /** @type {Record<string, Record<string, (...args: any[]) => unknown>>} */
    const namespaces = {};
    for (const { namespace, factory, keyOf, adopt, child } of KINDS) {
      const functions = (namespaces[namespace] ??= {});
      functions[factory] = (...args) => {
        const controller = controllers.claim({
          key: JSON.stringify([factory, ...keyOf(args)]),
          create: () => vscode[namespace][factory](...args),
          adopt: kept => adopt?.(/** @type {Controller} */ (kept), args)
        });
        return wrapped({
          controller: /** @type {Controller} */ (controller),
          namespace,
          child
        });
      };
    }
    return namespaces;
  }

  /** @param {string} [scope]  The entrypoint whose generation ended, or every one */
  function release(scope) {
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
    /** @returns {unknown[]} What disposing what the new code did not create again threw */
    dropUnclaimed: () => [
      ...[...families.values()]
        .map(childrenOf)
        .flatMap(({ child, kept }) => (child.isDropped ? kept.dropUnclaimed() : [])),
      ...controllers.dropUnclaimed()
    ],
    dropAll: controllers.dropAll
  };
}

module.exports = { createControllers };
