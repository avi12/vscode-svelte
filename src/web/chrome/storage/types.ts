/** The areas VS Code can honestly back; `managed` has no counterpart. */
export const StorageAreaName = {
  LOCAL: "local",
  SYNC: "sync",
  SESSION: "session"
} as const;

/** One of `StorageAreaName`'s values. */
export type StorageAreaName = (typeof StorageAreaName)[keyof typeof StorageAreaName];

/** One key's values before and after. */
export interface StorageChange {
  oldValue?: unknown;
  newValue?: unknown;
}

/** The changes by key. */
export type StorageChanges = Record<string, StorageChange>;

/** An area's limits. */
export interface StorageQuota {
  QUOTA_BYTES: number;
  QUOTA_BYTES_PER_ITEM?: number;
  MAX_ITEMS?: number;
}

/** Chrome's published limits. */
export const STORAGE_QUOTAS = {
  local: {
    QUOTA_BYTES: 10_485_760
  },
  sync: {
    QUOTA_BYTES: 102_400,
    QUOTA_BYTES_PER_ITEM: 8192,
    MAX_ITEMS: 512
  },
  session: {
    QUOTA_BYTES: 10_485_760
  }
} as const satisfies Record<StorageAreaName, StorageQuota>;
