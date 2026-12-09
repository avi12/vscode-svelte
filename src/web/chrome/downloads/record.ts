// A download as it is kept across hot swaps, and its changes
import type * as z from "zod";

import { publish } from "#web/core/channel.ts";
import type { Channel } from "#web/core/channel.ts";

import { DELTA_KEYS } from "./types.ts";
import type { DownloadDelta, DownloadItem, downloadOptions } from "./types.ts";

/** What a transfer does with a redirect: the web's `RequestRedirect` values it uses. */
export const DownloadRedirect = {
  FOLLOW: "follow",
  ERROR: "error"
} as const;

/** Why a running transfer was aborted. */
export const Intent = {
  PAUSE: "pause",
  CANCEL: "cancel"
} as const;

/** One of `Intent`'s values. */
export type Intent = (typeof Intent)[keyof typeof Intent];

/** One download and how to run it. */
export interface DownloadRecord {
  item: DownloadItem;
  options: z.output<typeof downloadOptions>;
  /** `error` for a page's, whose allowance names origins a redirect could leave. */
  redirect: (typeof DownloadRedirect)[keyof typeof DownloadRedirect];
  /** The folder it may be written in. */
  root: string;
  partPath: string | undefined;
  /** The path the user chose in the save dialog, which may be anywhere. */
  chosenPath: string | undefined;
  /** What the server calls this version, to resume only the same bytes. */
  etag: string | undefined;
  intent: Intent | undefined;
  controller: AbortController;
  running: Promise<void>;
}

/** The downloads kept across hot swaps. */
export interface DownloadsState {
  nextId: number;
  records: Map<number, DownloadRecord>;
  created: Channel<[item: DownloadItem]>;
  changed: Channel<[delta: DownloadDelta]>;
  erased: Channel<[id: number]>;
}

/** Applies `changes` and tells `onChanged` what differs. */
export function update({
  state,
  record,
  changes
}: {
  state: DownloadsState;
  record: DownloadRecord;
  changes: Partial<DownloadItem>;
}) {
  const before = { ...record.item };
  Object.assign(record.item, changes);
  const changed = DELTA_KEYS.filter(key => before[key] !== record.item[key]);
  if (changed.length === 0) {
    return;
  }

  const delta: DownloadDelta = {
    id: before.id,
    ...Object.fromEntries(
      changed.map(key => [
        key,
        {
          previous: before[key],
          current: record.item[key]
        }
      ])
    )
  };
  publish({
    channel: state.changed,
    args: [delta]
  });
}
