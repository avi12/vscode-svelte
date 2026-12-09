// How a running reader tells `dev` which signal formats it can read: a small file beside the signal file, which only
// a reader that knows it writes, so a reader that does not is never affected by it

import { randomUUID } from "node:crypto";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";

/** What follows the signal file's name in the announcement's. Must match `READER_FILE_SUFFIX` of `deliver/reader.rs`. */
export const READER_SUFFIX = ".reader";

/** The newest signal format this reader reads: 2 is the JSON envelope. Must match `ENVELOPE_FORMAT` of `deliver/reader.rs`. */
export const READER_FORMAT = 2;

/** The file beside the signal where its reader announces itself. */
export function announcementFile(signalFile: string) {
  return `${signalFile}${READER_SUFFIX}`;
}

/**
 * Announces this reader beside `signalFile`, over the announcement of an earlier reader of this window, and returns what
 * withdraws it. The announcement appears whole or not at all, and only the reader that wrote it withdraws it, as the
 * next one may have started before this one stops. A file that cannot be written leaves `dev` to the older format.
 */
export function announceReader(signalFile: string) {
  const file = announcementFile(signalFile);
  const text = JSON.stringify({
    format: READER_FORMAT,
    pid: process.pid,
    token: randomUUID()
  });
  try {
    const partial = `${file}.${process.pid}.tmp`;
    writeFileSync(partial, text);
    renameSync(partial, file);
  } catch {
    return () => {};
  }

  return () => {
    try {
      if (readFileSync(file, "utf8") === text) {
        rmSync(file, { force: true });
      }
    } catch {
      // Gone already
    }
  };
}
