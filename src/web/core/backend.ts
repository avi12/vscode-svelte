// Where stored items are: `globalState`, or memory that outlives hot swaps. Web storage and `chrome.storage` share it
import type { HostContext } from "./host.ts";

/** The items of one stored area. */
export interface StorageBackend {
  keys(): readonly string[];
  get(key: string): unknown;
  /** `undefined` removes. */
  update(key: string, value: unknown): PromiseLike<void> | void;
}

/** Items in `globalState` under `prefix`, apart from the extension's own keys; `isSynced` follows Settings Sync. */
export function mementoBackend({
  memento,
  prefix,
  isSynced = false
}: {
  memento: HostContext["globalState"];
  prefix: string;
  isSynced?: boolean;
}) {
  function keys() {
    return memento.keys().flatMap(key => (key.startsWith(prefix) ? [key.slice(prefix.length)] : []));
  }

  return {
    keys,
    get: key => memento.get(`${prefix}${key}`),
    async update(key, value) {
      await memento.update(`${prefix}${key}`, value);

      if (isSynced) {
        // Replaces the list, so an extension that syncs keys of its own cannot also use `chrome.storage.sync`
        memento.setKeysForSync(keys().map(name => `${prefix}${name}`));
      }
    }
  } satisfies StorageBackend;
}

/** Items in a map. */
export function memoryBackend(items: Map<string, unknown>) {
  return {
    keys: () => [...items.keys()],
    get: key => items.get(key),
    update(key, value) {
      if (value === undefined) {
        items.delete(key);
      } else {
        items.set(key, value);
      }
    }
  } satisfies StorageBackend;
}
