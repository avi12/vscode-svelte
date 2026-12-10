// Where a custom editor's document is backed up while the host swaps: a folder of the extension's global storage

import type { Uri } from "vscode";

import { isUriClass } from "#runtime/live/kept/api-guards.ts";
import { membersOf } from "#runtime/shared/zod/shapes.ts";
import type { Store } from "#runtime/swap/kernel.ts";

declare module "#runtime/swap/kept-states.ts" {
  interface KeptStates {
    storage: Storage;
  }
}

/** Where the extension may write, and how many backups were made there. */
interface Storage {
  uri: Uri | undefined;
  backups: number;
}

/** Where the extension may write, noted from its context. */
export function backupStorage(store: Pick<Store, "state">) {
  return store.state({
    name: "storage",
    create() {
      const storage: Storage = {
        uri: undefined,
        backups: 0
      };
      return storage;
    }
  });
}

/**
 * Names the folders backups are written to.
 * @returns Makes a new folder's address each time it is called
 */
export function backupDestination({ vscode, storage }: { vscode: unknown; storage: Storage }) {
  return () => {
    const uris = membersOf(vscode)["Uri"];
    storage.backups += 1;
    const { uri } = storage;
    if (!uri) {
      return undefined;
    }

    if (!isUriClass(uris)) {
      return undefined;
    }

    return uris.joinPath(uri, "swap-backups", `${Date.now()}-${storage.backups}`);
  };
}
