// @ts-check
// Where a custom editor's document is backed up while the host swaps: a folder of the extension's global storage
"use strict";

/**
 * Where the extension may write, noted from its context.
 * @param {{ state: (spec: { name: string, create: () => any }) => any }} store
 */
function backupStorage(store) {
  return store.state({
    name: "storage",
    create: () => ({
      uri: /** @type {any} */ (undefined),
      backups: 0
    })
  });
}

/**
 * @param {object} parts
 * @param {unknown} parts.vscode
 * @param {{ uri: import("vscode").Uri | undefined, backups: number }} parts.storage
 * @returns {() => import("vscode").Uri | undefined} Makes a new folder's address each time it is called
 */
function backupDestination({ vscode, storage }) {
  return () => {
    const { Uri: uris } = /** @type {{ Uri?: typeof import("vscode").Uri }} */ (vscode);
    storage.backups += 1;
    return storage.uri && uris?.joinPath(storage.uri, "swap-backups", `${Date.now()}-${storage.backups}`);
  };
}

module.exports = {
  backupDestination,
  backupStorage
};
