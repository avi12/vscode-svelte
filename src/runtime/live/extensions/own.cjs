// @ts-check
// What a live-developed extension reads of itself and of VS Code's TypeScript extension. The installed copy runs as
// from the Marketplace and holds hardly any contributions, so both are answered as the source would have them
"use strict";

const TYPESCRIPT_EXTENSION_ID = "vscode.typescript-language-features";

/**
 * Where the context's mode differs from what developing the extension natively gives.
 * @param {object} parts
 * @param {{ ExtensionMode?: typeof import("vscode").ExtensionMode }} parts.vscode
 * @param {object} parts.context
 */
function developmentMode({ vscode: { ExtensionMode }, context }) {
  const isInstalled = ExtensionMode !== undefined && Object(context).extensionMode === ExtensionMode.Production;
  return isInstalled
    ? {
        extensionMode: ExtensionMode.Development
      }
    : {};
}

/**
 * `vscode.extensions`' lookups, which give this extension the manifest as it is now, and a TypeScript API that reaches
 * its server plugins where `dev` put them.
 * @param {object} parts
 * @param {{ getExtension: (...args: any[]) => any, all: readonly any[] }} parts.extensions  VS Code's namespace
 * @param {import("../generation.cjs").Generation} parts.generation
 * @param {import("../../swap/kernel.cjs").Store} parts.store
 * @param {() => unknown} parts.manifest  The extension's description now
 * @param {() => string | undefined} parts.ownId
 */
function createExtensionLookups({ extensions, generation, store, manifest, ownId }) {
  /** What each proxied plugin was configured with last, as they all share the proxy's one configuration. */
  const configurations = store.state({
    name: "typescript.configurations",
    create: () => /** @type {Record<string, unknown>} */ ({})
  });

  /** @param {any} api */
  function configurableApi(api) {
    return (
      api &&
      generation.wrap({
        real: api,
        overrides: {
          /**
           * @param {string} name
           * @param {unknown} configuration
           */
          configurePlugin(name, configuration) {
            // Required at the call, so it is the one the plan was noted in
            const { addressed } = require("../../companions/manifest/plugin-configurations.cjs");
            return api.configurePlugin(
              ...addressed({
                configurations,
                name,
                configuration
              })
            );
          }
        }
      })
    );
  }

  /** @param {any} exported */
  function configurableExports(exported) {
    return (
      exported &&
      generation.wrap({
        real: exported,
        overrides: {
          getAPI: (/** @type {number} */ version) => configurableApi(exported.getAPI(version))
        }
      })
    );
  }

  /** @param {any} extension */
  function typescriptStandIn(extension) {
    return generation.wrap({
      real: extension,
      overrides: {
        get exports() {
          return configurableExports(extension.exports);
        },
        activate: async () => configurableExports(await extension.activate())
      }
    });
  }

  /** @param {any} extension */
  function standIn(extension) {
    if (!extension) {
      return extension;
    }

    const id = String(extension.id).toLowerCase();
    if (id === TYPESCRIPT_EXTENSION_ID) {
      return typescriptStandIn(extension);
    }

    const packageJSON = id === ownId()?.toLowerCase() ? manifest() : undefined;
    // VS Code's own object where it already holds the manifest, so it keeps what only that has
    return packageJSON === undefined || packageJSON === extension.packageJSON
      ? extension
      : generation.wrap({
          real: extension,
          overrides: {
            packageJSON
          }
        });
  }

  const answers = store.escape({
    prefix: "api.extensions",
    functions: {
      getExtension: (/** @type {unknown[]} */ ...args) => standIn(extensions.getExtension(...args)),
      all: () => extensions.all.map(standIn)
    }
  });
  return {
    getExtension: answers.getExtension,
    get all() {
      return answers.all();
    }
  };
}

module.exports = {
  developmentMode,
  createExtensionLookups
};
