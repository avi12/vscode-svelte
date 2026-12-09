// Where a custom editor's document is backed up while the host swaps: a folder of the extension's global storage

/** Where the extension may write, noted from its context. */
import type { Uri } from "vscode";

export function backupStorage(store: { state: (spec: { name: string; create: () => any }) => any }) {
  return store.state({
    name: "storage",
    create: () => ({
      uri: undefined as any,
      backups: 0
    })
  });
}

/** @returns Makes a new folder's address each time it is called */
export function backupDestination({
  vscode,
  storage
}: {
  vscode: unknown;
  storage: {
    uri: Uri | undefined;
    backups: number;
  };
}) {
  return () => {
    const { Uri: uris } = vscode as { Uri?: typeof Uri };
    storage.backups += 1;
    return storage.uri && uris?.joinPath(storage.uri, "swap-backups", `${Date.now()}-${storage.backups}`);
  };
}
