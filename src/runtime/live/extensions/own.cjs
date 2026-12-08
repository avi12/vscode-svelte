// @ts-check
// What a live-developed extension reads of itself. The installed copy runs as from the Marketplace and holds no
// contributions, so both its mode and its manifest are answered as the source would have them
"use strict";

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
 * `vscode.extensions`' lookups, which give this extension the manifest as it is now.
 * @param {object} parts
 * @param {{ getExtension: (...args: any[]) => any, all: readonly any[] }} parts.extensions  VS Code's namespace
 * @param {import("../generation.cjs").Generation} parts.generation
 * @param {import("../../swap/kernel.cjs").Store} parts.store
 * @param {() => unknown} parts.manifest  The extension's description now
 * @param {() => string | undefined} parts.ownId
 */
function createExtensionLookups({ extensions, generation, store, manifest, ownId }) {
  /** @param {any} extension */
  function standIn(extension) {
    if (!extension) {
      return extension;
    }

    const packageJSON = String(extension.id).toLowerCase() === ownId()?.toLowerCase() ? manifest() : undefined;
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
