// `chrome.storage` over `globalState` (`local`, `sync`) and memory that outlives hot swaps (`session`)
import { mementoBackend, memoryBackend } from "#web/core/backend.ts";
import type { StorageBackend } from "#web/core/backend.ts";
import { publish } from "#web/core/channel.ts";
import { channelEvent } from "#web/core/event.ts";
import type { Disposal } from "#web/core/event.ts";
import type { HostContext } from "#web/core/host.ts";
import type { KeptState } from "#web/core/kept.ts";

import { StorageArea } from "./area.ts";
import { STORAGE_QUOTAS, StorageAreaName } from "./types.ts";

/** What the items' keys in `globalState` start with. */
const PREFIX = "chrome.storage.";

/** `chrome.storage` for one generation. */
export function createStorage({
  disposal,
  context,
  state
}: {
  disposal: Disposal;
  context: HostContext;
  state: KeptState;
}) {
  const changed = state.storageChanged;
  function area({ name, backend }: { name: StorageAreaName; backend: StorageBackend }) {
    return new StorageArea({
      disposal,
      name,
      backend,
      quota: STORAGE_QUOTAS[name],
      changed,
      publishChanges: changes =>
        publish({
          channel: changed,
          args: [changes, name]
        })
    });
  }

  function persistent(name: StorageAreaName) {
    return area({
      name,
      backend: mementoBackend({
        memento: context.globalState,
        prefix: `${PREFIX}${name}.`,
        isSynced: name === StorageAreaName.SYNC
      })
    });
  }

  return {
    local: persistent(StorageAreaName.LOCAL),
    sync: persistent(StorageAreaName.SYNC),
    session: area({
      name: StorageAreaName.SESSION,
      backend: memoryBackend(state.sessionItems)
    }),
    onChanged: channelEvent({
      disposal,
      channel: changed
    })
  };
}
