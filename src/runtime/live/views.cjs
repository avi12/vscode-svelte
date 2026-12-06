// @ts-check
"use strict";
const { createStore } = require("../swap/kernel.cjs");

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

  /**
   * @param {object} parts
   * @param {string} parts.viewType
   * @param {ViewOptions} parts.options
   */
  function keepViewType({ viewType, options }) {
    const kept = surfaces.keep((/** @type {KeptViewType} */ type) => [
      window.registerWebviewViewProvider(viewType, { resolveWebviewView: resolveView(type) }, options)
    ]);
    viewTypes.set(viewType, kept);
    return kept;
  }

  return store.escape({
    prefix: "views",
    functions: {
      /** The ids of the registered views on screen. */
      visibleViews: () =>
        [...viewTypes].flatMap(([viewType, { surfaces: open }]) =>
          [...open].some(surface => Object(surface.real).visible === true) ? [viewType] : []
        ),
      /**
       * Registers a view type with VS Code once for the loader's lifetime; each generation only rebinds the provider the
       * registration forwards to. The options are the first registration's: changing them takes a window reload.
       * @param {string} viewType
       * @param {Provider} provider
       * @param {ViewOptions} [options]
       */
      registerWebviewViewProvider(
        /** @type {string} */ viewType,
        /** @type {Provider} */ provider,
        /** @type {ViewOptions} */ options
      ) {
        const kept =
          viewTypes.get(viewType) ??
          keepViewType({
            viewType,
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
