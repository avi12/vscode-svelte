// @ts-check
"use strict";
const { createStore } = require("../swap/kernel.cjs");
const { createRegistration } = require("./webviews/registration-options.cjs");

/** Names how a view is resolved. */
const RESOLVER = "view";

/** @typedef {import("./surfaces.cjs").Surfaces} Surfaces */
/** @typedef {import("vscode").WebviewViewProvider} Provider */
/** @typedef {import("./surfaces.cjs").KeptType<Provider>} KeptViewType */
/** @typedef {Parameters<typeof import("vscode").window.registerWebviewViewProvider>[2]} ViewOptions */
/** @typedef {(viewType: string, provider: Provider, options?: ViewOptions) => import("./disposables.cjs").Disposable} Register */
/** @typedef {import("./webviews/registration-options.cjs").Registration} Registration */

/**
 * The live `window.registerWebviewViewProvider`.
 * @param {object} parts
 * @param {{ registerWebviewViewProvider: Register }} parts.window
 * @param {Surfaces} parts.surfaces
 * @param {import("./webviews/registration-options.cjs").RegistrationOptions} parts.registrations
 * @param {import("../swap/kernel.cjs").Store} [parts.store]
 */
function createViewRegistrar({ window, surfaces, registrations, store = createStore() }) {
  const viewTypes = store.state({
    name: "views",
    create: () => /** @type {Map<string, { kept: KeptViewType, registration: Registration }>} */ (new Map())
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
   * @param {object} parts
   * @param {string} parts.viewType
   * @param {ViewOptions} parts.options
   */
  function keepViewType({ viewType, options }) {
    const kept = surfaces.keep((/** @type {KeptViewType} */ type) => {
      const standIn = { resolveWebviewView: resolveView(type) };
      return [
        createRegistration({
          register: next => window.registerWebviewViewProvider(viewType, standIn, next),
          options
        })
      ];
    });
    const entry = {
      kept,
      registration: /** @type {Registration} */ (kept.owned[0])
    };
    kept.onRetired = forgetting(viewType);
    viewTypes.set(viewType, entry);
    return entry;
  }

  return store.escape({
    prefix: "views",
    functions: {
      /** The ids of the registered views on screen. */
      visibleViews: () =>
        [...viewTypes].flatMap(([viewType, { kept }]) =>
          [...kept.surfaces].some(surface => Object(surface.real).visible === true) ? [viewType] : []
        ),
      /** The ids of the views that hold a page, on screen or not. */
      openViews: () => [...viewTypes].flatMap(([viewType, { kept }]) => (kept.surfaces.size > 0 ? [viewType] : [])),
      /**
       * Registers a view type with VS Code once for the loader's lifetime; each generation only rebinds the provider the
       * registration forwards to. Other options register it anew once the view is closed.
       * @param {string} viewType
       * @param {Provider} provider
       * @param {ViewOptions} [options]
       */
      registerWebviewViewProvider(
        /** @type {string} */ viewType,
        /** @type {Provider} */ provider,
        /** @type {ViewOptions} */ options
      ) {
        const { kept, registration } =
          viewTypes.get(viewType) ??
          keepViewType({
            viewType,
            options
          });
        registrations.want({
          viewType,
          kept,
          registration,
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
