// @ts-check
"use strict";
const { NEVER_CANCELLED } = require("./surfaces.cjs");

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
 */
function createViewRegistrar({ window, surfaces }) {
  /** @type {Map<string, KeptViewType>} */
  const viewTypes = new Map();

  /**
   * @param {object} parts
   * @param {string} parts.viewType
   * @param {ViewOptions} parts.options
   */
  function keepViewType({ viewType, options }) {
    const kept = surfaces.keep((/** @type {KeptViewType} */ type) => [
      window.registerWebviewViewProvider(
        viewType,
        {
          resolveWebviewView: (view, context, token) =>
            surfaces.open({
              kept: type,
              real: view,
              first: ({ provider, wrapped }) => provider.resolveWebviewView(wrapped, context, token),
              again: ({ provider, wrapped }) =>
                provider.resolveWebviewView(wrapped, { state: undefined }, NEVER_CANCELLED)
            })
        },
        options
      )
    ]);
    viewTypes.set(viewType, kept);
    return kept;
  }

  return {
    /** The ids of the registered views on screen. */
    visibleViews: () =>
      [...viewTypes].flatMap(([viewType, { surfaces: open }]) =>
        [...open].some(surface => surface.isShown()) ? [viewType] : []
      ),
    /**
     * Registers a view type with VS Code once for the loader's lifetime; each generation only rebinds the provider the
     * registration forwards to. The options are the first registration's: changing them takes a window reload.
     * @param {string} viewType
     * @param {Provider} provider
     * @param {ViewOptions} [options]
     */
    registerWebviewViewProvider(viewType, provider, options) {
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
  };
}

module.exports = { createViewRegistrar };
