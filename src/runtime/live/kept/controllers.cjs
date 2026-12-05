// @ts-check
// Test, comment, source control and notebook controllers, which stay across generations with what they hold: test items
// and runs, comment threads, the commit message and resource groups, the picked kernel.
"use strict";
const { createKeptResources } = require("./resources.cjs");

/** @typedef {import("../disposables.cjs").Disposable & Record<string, any>} Controller */
/**
 * A child a controller creates and the next generation takes over.
 * @typedef {object} Child
 * @property {string} method  The controller's function that creates it
 * @property {(args: any[]) => string} keyOf  What a later generation asks for it by
 * @property {(child: any, args: any[]) => void} [adopt]  Applies the later request
 * @property {boolean} isDropped  Whether one the new code does not create goes; a comment thread holds what users wrote
 */
/**
 * @typedef {object} Kind
 * @property {string} namespace  Where the factory is, such as `tests`
 * @property {string} factory  Such as `createTestController`
 * @property {(args: any[]) => unknown[]} keyOf  What cannot change after creation
 * @property {(controller: Controller, args: any[]) => void} [adopt]  Resets what the previous code set
 * @property {Child} [child]  What it creates that is kept
 */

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
    child: {
      method: "createCommentThread",
      keyOf: ([uri, range]) => JSON.stringify([uri, range]),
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
 */
function createControllers({ vscode, generation }) {
  const controllers = createKeptResources({ scopeOf: generation.currentScope });
  /**
   * The kept children of each controller.
   * @typedef {{ scope: string | undefined, child: Child, kept: ReturnType<typeof createKeptResources> }} Family
   * @type {Map<Controller, Family>}
   */
  const families = new Map();

  /**
   * What the extension gets: the controller, whose child factory hands over what an ended generation made.
   * @param {{ controller: Controller, child: Child | undefined }} parts
   */
  function wrapped({ controller, child }) {
    if (!child) {
      return generation.wrap({ real: controller });
    }

    const family = families.get(controller) ?? {
      scope: generation.currentScope(),
      child,
      kept: createKeptResources({ scopeOf: () => undefined })
    };
    families.set(controller, family);
    return generation.wrap({
      real: controller,
      overrides: {
        /** @param {...any} args */
        [child.method]: (...args) =>
          family.kept.claim({
            key: child.keyOf(args),
            create: () => controller[child.method](...args),
            adopt: made => child.adopt?.(made, args)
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
        family.kept.release();
      }
    }
  }

  return {
    factories: factories(),
    release,
    /** @returns {unknown[]} What disposing what the new code did not create again threw */
    dropUnclaimed: () => [
      ...[...families.values()].flatMap(({ child, kept }) => (child.isDropped ? kept.dropUnclaimed() : [])),
      ...controllers.dropUnclaimed()
    ],
    dropAll: controllers.dropAll
  };
}

module.exports = { createControllers };
