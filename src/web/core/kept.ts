// What the APIs of one extension hold across hot swaps. Only data: every function runs from the current code
import type { AlarmState } from "#web/chrome/alarms/types.ts";
import type { DownloadsState } from "#web/chrome/downloads/record.ts";
import type { MessageReceiver } from "#web/chrome/runtime/messaging.ts";
import type { InstalledDetails } from "#web/chrome/runtime/types.ts";
import type { StorageAreaName, StorageChanges } from "#web/chrome/storage/types.ts";
import type { DeviceServer } from "#web/device-page/server.ts";

import { createChannel } from "./channel.ts";

declare global {
  // Several extensions share one extension host, so the state is by extension id
  var vscodeSvelteWeb: Map<string, KeptState> | undefined;
}

/** The state one extension keeps across hot swaps. */
export type KeptState = ReturnType<typeof createState>;

function createState() {
  const downloads: DownloadsState = {
    nextId: 1,
    records: new Map(),
    created: createChannel(),
    changed: createChannel(),
    erased: createChannel()
  };
  const alarms: AlarmState = {
    entries: new Map(),
    fired: createChannel()
  };
  return {
    downloads,
    alarms,
    storageChanged: createChannel<[changes: StorageChanges, areaName: StorageAreaName]>(),
    sessionItems: new Map<string, unknown>(),
    sessionStorageItems: new Map<string, unknown>(),
    notifications: {
      nextId: 1,
      open: new Map<string, symbol>(),
      buttonClicked: createChannel<[notificationId: string, buttonIndex: number]>(),
      closed: createChannel<[notificationId: string, byUser: boolean]>()
    },
    /** The latest web `Notification` of each tag. */
    notificationTags: new Map<string, symbol>(),
    // Both wait for their first listener: they happen before any code can add one
    installed: createChannel<[details: InstalledDetails]>(true),
    startup: createChannel<[]>(true),
    hasCheckedInstall: false,
    receivers: new Set<MessageReceiver>(),
    saveTargets: new WeakMap<object, Map<string, string>>(),
    /** The server of each device page, which outlives its generations. */
    deviceServers: new Map<string, Promise<DeviceServer>>(),
    tabIds: {
      next: 1,
      ids: new WeakMap<object, number>()
    }
  };
}

/** The state of the extension `id`, made once per extension host. */
export function keptState(id: string) {
  const all = (globalThis.vscodeSvelteWeb ??= new Map());
  const known = all.get(id);
  if (known !== undefined) {
    return known;
  }

  const state = createState();
  all.set(id, state);
  return state;
}
