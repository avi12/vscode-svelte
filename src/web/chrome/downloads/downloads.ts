// `chrome.downloads`, writing under the user's Downloads folder or the workspace, or where the user chose
import { rm } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

import { publish } from "#web/core/channel.ts";
import { channelEvent } from "#web/core/event.ts";
import type { Disposal } from "#web/core/event.ts";
import type { EditorHost } from "#web/core/host.ts";
import { parseOrThrow } from "#web/core/parse.ts";

import { isTaken, safeSegments } from "./filename.ts";
import { selectItems } from "./query.ts";
import { Intent, update } from "./record.ts";
import type { DownloadRecord, DownloadsState } from "./record.ts";
import { interrupt, transfer } from "./transfer.ts";
import { downloadOptions, downloadQuery, DownloadState, InterruptReason } from "./types.ts";
import type { DownloadOptions, DownloadQuery } from "./types.ts";

/** Where a relative `filename` lies. */
export const DownloadLocation = {
  DOWNLOADS: "downloads",
  WORKSPACE: "workspace"
} as const;

/** One of `DownloadLocation`'s values. */
export type DownloadLocation = (typeof DownloadLocation)[keyof typeof DownloadLocation];

/** What `createDownloads` needs. */
export interface DownloadsParts {
  disposal: Disposal;
  state: DownloadsState;
  host: Pick<EditorHost, "confirm" | "pickSavePath" | "workspacePath" | "revealInOs" | "openFolder">;
  location?: DownloadLocation | undefined;
}

function newRecord({
  id,
  root,
  options,
  redirect
}: Pick<DownloadRecord, "root" | "options" | "redirect"> & { id: number }) {
  const record: DownloadRecord = {
    item: {
      id,
      url: options.url,
      finalUrl: options.url,
      filename: "",
      mime: "",
      startTime: new Date().toISOString(),
      state: DownloadState.IN_PROGRESS,
      paused: false,
      canResume: false,
      bytesReceived: 0,
      totalBytes: -1,
      fileSize: -1,
      exists: false
    },
    options,
    root,
    redirect,
    partPath: undefined,
    chosenPath: undefined,
    etag: undefined,
    intent: undefined,
    controller: new AbortController(),
    running: Promise.resolve()
  };
  return record;
}

/** `chrome.downloads` for one generation. */
export function createDownloads({ disposal, state, host, location = DownloadLocation.DOWNLOADS }: DownloadsParts) {
  function rootFolder() {
    if (location === DownloadLocation.DOWNLOADS) {
      return path.join(homedir(), "Downloads");
    }

    const workspace = host.workspacePath();
    if (workspace === undefined) {
      throw new Error("No workspace folder is open to download into");
    }

    return workspace;
  }

  function recordOf(downloadId: number) {
    const record = state.records.get(downloadId);
    if (record === undefined) {
      throw new Error("Invalid downloadId");
    }

    return record;
  }

  function start(record: DownloadRecord) {
    record.intent = undefined;
    record.controller = new AbortController();
    record.running = transfer({
      state,
      record,
      host
    });
  }

  async function stop({ record, intent }: { record: DownloadRecord; intent: Intent }) {
    record.intent = intent;
    record.controller.abort();
    await record.running;
  }

  function select(query: DownloadQuery) {
    return selectItems({
      items: [...state.records.values()].map(({ item }) => item),
      query: parseOrThrow({
        schema: downloadQuery,
        input: query
      })
    });
  }

  async function begin({ options, redirect }: { options: DownloadOptions; redirect: DownloadRecord["redirect"] }) {
    const parsed = parseOrThrow({
      schema: downloadOptions,
      input: options
    });
    if (parsed.filename !== undefined) {
      safeSegments(parsed.filename);
    }

    const record = newRecord({
      id: state.nextId++,
      root: rootFolder(),
      options: parsed,
      redirect
    });
    state.records.set(record.item.id, record);
    publish({
      channel: state.created,
      args: [{ ...record.item }]
    });
    start(record);
    return record.item.id;
  }

  return {
    /** Resolves with the id once the download is listed. */
    download: (options: DownloadOptions) =>
      begin({
        options,
        redirect: "follow"
      }),
    /** For a page, whose allowance a redirect could leave; not part of `chrome.downloads`. */
    downloadWithoutRedirects: (options: DownloadOptions) =>
      begin({
        options,
        redirect: "error"
      }),
    async pause(downloadId: number) {
      const record = recordOf(downloadId);
      const isNotRunning = record.item.state !== DownloadState.IN_PROGRESS || record.item.paused;
      if (isNotRunning) {
        throw new Error("Download must be in progress");
      }

      await stop({
        record,
        intent: Intent.PAUSE
      });
      update({
        state,
        record,
        changes: {
          paused: true,
          canResume: true
        }
      });
    },
    async resume(downloadId: number) {
      const record = recordOf(downloadId);
      const isInterrupted = record.item.state === DownloadState.INTERRUPTED && record.item.canResume;
      if (!record.item.paused && !isInterrupted) {
        throw new Error("Download cannot be resumed");
      }

      update({
        state,
        record,
        changes: {
          state: DownloadState.IN_PROGRESS,
          paused: false,
          canResume: false
        }
      });
      delete record.item.error;
      delete record.item.endTime;
      start(record);
    },
    /** A download that already ended stays as it is. */
    async cancel(downloadId: number) {
      const record = recordOf(downloadId);
      const isOver = record.item.state !== DownloadState.IN_PROGRESS && !record.item.canResume;
      if (isOver) {
        return;
      }

      await stop({
        record,
        intent: Intent.CANCEL
      });

      // It may have finished before the abort reached it
      if (record.item.state !== DownloadState.COMPLETE) {
        await interrupt({
          parts: {
            state,
            record,
            host
          },
          reason: InterruptReason.USER_CANCELED
        });
      }
    },
    async search(query: DownloadQuery) {
      return Promise.all(
        select(query).map(async item => ({
          ...item,
          exists: item.state === DownloadState.COMPLETE && (await isTaken(item.filename))
        }))
      );
    },
    /** Forgets finished downloads; their files stay. */
    async erase(query: DownloadQuery) {
      const ids = select(query)
        .filter(item => item.state !== DownloadState.IN_PROGRESS)
        .map(({ id }) => id);
      for (const id of ids) {
        state.records.delete(id);
        publish({
          channel: state.erased,
          args: [id]
        });
      }
      return ids;
    },
    async removeFile(downloadId: number) {
      const record = recordOf(downloadId);
      if (record.item.state !== DownloadState.COMPLETE) {
        throw new Error("Download must be complete");
      }

      await rm(record.item.filename);
      update({
        state,
        record,
        changes: {
          exists: false
        }
      });
    },
    async show(downloadId: number) {
      const { filename } = recordOf(downloadId).item;
      if (filename !== "") {
        await host.revealInOs(filename);
      }
    },
    async showDefaultFolder() {
      await host.openFolder(rootFolder());
    },
    onCreated: channelEvent({
      disposal,
      channel: state.created
    }),
    onChanged: channelEvent({
      disposal,
      channel: state.changed
    }),
    onErased: channelEvent({
      disposal,
      channel: state.erased
    })
  };
}
