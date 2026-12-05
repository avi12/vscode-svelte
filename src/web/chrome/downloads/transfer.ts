// One run of a download: fetch into a ".part" file, then give it its name
import { randomUUID } from "node:crypto";
import { open, rename, rm, stat } from "node:fs/promises";
import path from "node:path";

import type { EditorHost } from "#web/core/host.ts";

import { isTaken, markFromWeb, moveToFree, prepareTarget, safeSegments, suggestedName } from "./filename.ts";
import { Intent, update } from "./record.ts";
import type { DownloadRecord, DownloadsState } from "./record.ts";
import { DownloadState, FilenameConflictAction, InterruptReason } from "./types.ts";

const HTTP_PARTIAL = 206;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_SERVER_ERROR = 500;
const OVERWRITE = "Overwrite";

/** What one run of a download needs. */
export interface TransferParts {
  state: DownloadsState;
  record: DownloadRecord;
  host: Pick<EditorHost, "confirm" | "pickSavePath">;
}

class Interruption extends Error {
  readonly reason: InterruptReason;

  constructor(reason: InterruptReason) {
    super(reason);
    this.reason = reason;
  }
}

function reasonOfStatus(status: number) {
  if (status === HTTP_UNAUTHORIZED) {
    return InterruptReason.SERVER_UNAUTHORIZED;
  }

  if (status === HTTP_FORBIDDEN) {
    return InterruptReason.SERVER_FORBIDDEN;
  }

  return status >= HTTP_SERVER_ERROR ? InterruptReason.SERVER_FAILED : InterruptReason.SERVER_BAD_CONTENT;
}

async function request({ options, item, etag, partPath, controller, redirect }: DownloadRecord) {
  const headers = new Headers(options.headers.map(({ name, value }) => [name, value]));
  const isResuming = partPath !== undefined && item.bytesReceived > 0;
  if (isResuming) {
    headers.set("range", `bytes=${item.bytesReceived}-`);

    if (etag !== undefined) {
      headers.set("if-range", etag);
    }
  }

  const response = await fetch(options.url, {
    method: options.method,
    headers,
    redirect,
    signal: controller.signal,
    ...(options.body !== undefined && {
      body: options.body
    })
  });
  if (!response.ok) {
    throw new Interruption(reasonOfStatus(response.status));
  }

  return response;
}

/** The path the download is headed for, asking the user with `saveAs`. */
async function decidePath({ parts, response }: { parts: TransferParts; response: Response }) {
  const { record, host } = parts;
  const { filename, saveAs } = record.options;
  const segments =
    filename === undefined
      ? [
          suggestedName({
            disposition: response.headers.get("content-disposition"),
            url: record.item.finalUrl
          })
        ]
      : safeSegments(filename);
  const target = await prepareTarget({
    root: record.root,
    segments
  });
  if (!saveAs) {
    return target;
  }

  record.chosenPath = await host.pickSavePath(target);

  if (record.chosenPath === undefined) {
    throw new Interruption(InterruptReason.USER_CANCELED);
  }

  return record.chosenPath;
}

async function receive({ parts, response }: { parts: TransferParts; response: Response }) {
  const { state, record } = parts;
  const isResumed = response.status === HTTP_PARTIAL && record.item.bytesReceived > 0;
  const length = Number(response.headers.get("content-length") ?? Number.NaN);
  const received = isResumed ? record.item.bytesReceived : 0;
  update({
    state,
    record,
    changes: {
      bytesReceived: received,
      totalBytes: Number.isNaN(length) ? -1 : received + length,
      canResume: response.headers.get("accept-ranges") === "bytes" || isResumed
    }
  });
  record.etag = response.headers.get("etag") ?? undefined;
  const file = await open(record.partPath ?? "", isResumed ? "a" : "w");
  try {
    for await (const chunk of response.body ?? []) {
      await file.write(chunk);
      record.item.bytesReceived += chunk.byteLength;
    }
  } finally {
    await file.close();
  }
}

/** `target` if the user agrees to replace what is there. */
async function confirmedPath({ host, target }: { host: TransferParts["host"]; target: string }) {
  const isAgreed = await host.confirm({
    message: `A download wants to replace ${target}`,
    action: OVERWRITE
  });
  return isAgreed ? target : undefined;
}

/** Gives the whole file its name without ever replacing one the user did not agree to replace. */
async function finish({ parts, target }: { parts: TransferParts; target: string }) {
  const { record, host } = parts;
  const part = record.partPath ?? "";
  const { conflictAction } = record.options;
  if (record.chosenPath !== undefined) {
    await rename(part, record.chosenPath);
    return record.chosenPath;
  }

  const isConflict = conflictAction !== FilenameConflictAction.UNIQUIFY && (await isTaken(target));
  if (!isConflict) {
    return moveToFree({
      part,
      target
    });
  }

  const agreed =
    conflictAction === FilenameConflictAction.PROMPT
      ? await host.pickSavePath(target)
      : await confirmedPath({
          host,
          target
        });
  if (agreed === undefined) {
    throw new Interruption(InterruptReason.USER_CANCELED);
  }

  await rename(part, agreed);
  return agreed;
}

async function run(parts: TransferParts) {
  const { state, record } = parts;
  const response = await request(record);
  update({
    state,
    record,
    changes: {
      finalUrl: response.url || record.options.url,
      mime: response.headers.get("content-type")?.split(";")[0] ?? ""
    }
  });
  const target =
    record.item.filename ||
    (await decidePath({
      parts,
      response
    }));
  record.partPath ??= path.join(path.dirname(target), `${path.basename(target)}.${randomUUID()}.part`);
  update({
    state,
    record,
    changes: {
      filename: target
    }
  });
  await receive({
    parts,
    response
  });
  const filename = await finish({
    parts,
    target
  });
  record.partPath = undefined;
  await markFromWeb(filename);
  const { size } = await stat(filename);
  update({
    state,
    record,
    changes: {
      filename,
      state: DownloadState.COMPLETE,
      endTime: new Date().toISOString(),
      canResume: false,
      totalBytes: size,
      fileSize: size,
      exists: true
    }
  });
}

/** Ends the download as interrupted; its bytes stay only when it can resume. */
export async function interrupt({ parts, reason }: { parts: TransferParts; reason: InterruptReason }) {
  const { state, record } = parts;
  const canResume = reason === InterruptReason.NETWORK_FAILED && record.item.canResume && record.partPath !== undefined;
  if (!canResume && record.partPath !== undefined) {
    await rm(record.partPath, { force: true });
    record.partPath = undefined;
  }

  update({
    state,
    record,
    changes: {
      state: DownloadState.INTERRUPTED,
      error: reason,
      canResume,
      paused: false,
      endTime: new Date().toISOString()
    }
  });
}

/** Runs until the download is whole, paused, canceled or broken. It never rejects. */
export async function transfer(parts: TransferParts) {
  try {
    await run(parts);
  } catch (error) {
    const { intent } = parts.record;
    // Whoever paused or canceled says what the download is now
    const isStopped = intent === Intent.PAUSE || intent === Intent.CANCEL;
    if (isStopped) {
      return;
    }

    const isFile = error instanceof Error && "code" in error && "path" in error;
    const fallback = isFile ? InterruptReason.FILE_FAILED : InterruptReason.NETWORK_FAILED;
    await interrupt({
      parts,
      reason: error instanceof Interruption ? error.reason : fallback
    });
  }
}
