// @ts-check
"use strict";
const { createStore } = require("../swap/kernel.cjs");
const { leaveViews, takeView } = require("./webviews/handoff.cjs");
const { viewOptions, wantView } = require("./webviews/registration-options.cjs");

/** Names how a view is resolved. */
const RESOLVER = "view";

/** @typedef {import("./surfaces.cjs").Surfaces} Surfaces */
/** @typedef {import("vscode").WebviewViewProvider} Provider */
/** @typedef {import("./surfaces.cjs").KeptType<Provider>} KeptViewType */
/** @typedef {Parameters<typeof import("vscode").window.registerWebviewViewProvider>[2]} ViewOptions */
/** @typedef {(viewType: string, provider: Provider, options?: ViewOptions) => import("./disposables.cjs").Disposable} Register */

/**
 * The live `window.registerWebviewViewProvider`.
 * @param {object} parts
 * @param {{ registerWebviewViewProvider: Register }} parts.window
 * @param {Surfaces} parts.surfaces
 * @param {import("../swap/kernel.cjs").Store} [parts.store]
 */
function createViewRegistrar({ window, surfaces, store = createStore() }) {
  const viewTypes = store.state({
    name: "views",
    create: () => /** @type {Map<string, KeptViewType>} */ (new Map())
  });

  surfaces.resolving({
    resolver: RESOLVER,
    resolve: ({ provider, wrapped, request, token, isAgain }) =>
      provider.resolveWebviewView(wrapped, isAgain ? { state: undefined } : request, token)
  });
  const resolveView = store.delegating({
    name: "views.resolve",
    implementation: (
      /** @type {KeptViewType} */ kept,
      /** @type {import("vscode").WebviewView} */ view,
      /** @type {unknown} */ context,
      /** @type {import("vscode").CancellationToken} */ token
    ) =>
      surfaces.open({
        kept,
        real: view,
        resolver: RESOLVER,
        request: context,
        token
      })
  });

  const forgetting = store.delegating({
    name: "views.forget",
    implementation: (/** @type {string} */ viewType) => viewTypes.delete(viewType)
  });

  /**
   * The kept type of a view type: the one a predecessor left, whose open views this version resolves again, or a new
   * registration with VS Code. The stand-in forwards to `route`, which the loader that holds the type sets.
   * @param {string} viewType
   */
  function keepViewType(viewType) {
    const handed = takeView(viewType);
    const kept = handed
      ? surfaces.reclaim(handed)
      : surfaces.keep((/** @type {KeptViewType} */ type) => {
          const standIn = {
            resolveWebviewView: (
              /** @type {import("vscode").WebviewView} */ view,
              /** @type {unknown} */ context,
              /** @type {import("vscode").CancellationToken} */ token
            ) => type.route?.(view, context, token)
          };
          return [window.registerWebviewViewProvider(viewType, standIn, viewOptions())];
        });
    kept.route = resolveView(kept);
    kept.onRetired = forgetting(viewType);
    viewTypes.set(viewType, kept);
    return kept;
  }

  return store.escape({
    prefix: "views",
    functions: {
      /** The ids of the registered views on screen. */
      visibleViews: () =>
        [...viewTypes].flatMap(([viewType, kept]) =>
          [...kept.surfaces].some(surface => Object(surface.real).visible === true) ? [viewType] : []
        ),
      /**
       * Leaves the view types for the loader of the renamed extension, which takes them with their open views.
       * @returns {number} How many pages stay open in them
       */
      handOff() {
        const left = new Map(viewTypes);
        let pages = 0;
        for (const [viewType, kept] of left) {
          pages += kept.surfaces.size;
          surfaces.release(kept);
          kept.onRetired = undefined;
          viewTypes.delete(viewType);
        }
        leaveViews(left);
        return pages;
      },
      /**
       * Registers a view type with VS Code once for the loader's lifetime; each generation only rebinds the provider the
       * registration forwards to.
       * @param {string} viewType
       * @param {Provider} provider
       * @param {ViewOptions} [options]
       */
      registerWebviewViewProvider(
        /** @type {string} */ viewType,
        /** @type {Provider} */ provider,
        /** @type {ViewOptions} */ options
      ) {
        const kept = viewTypes.get(viewType) ?? keepViewType(viewType);
        wantView({
          kept,
          options
        });
        return surfaces.bind({
          kept,
          provider
        });
      }
    }
  });
}

module.exports = { createViewRegistrar };
