// @ts-check
// How a running reader tells `dev` which signal formats it can read: a small file beside the signal file, which only
// a reader that knows it writes, so a reader that does not is never affected by it
"use strict";
const { randomUUID } = require("node:crypto");
const { readFileSync, renameSync, rmSync, writeFileSync } = require("node:fs");

/** What follows the signal file's name in the announcement's. Must match `READER_FILE_SUFFIX` of `deliver/reader.rs`. */
const READER_SUFFIX = ".reader";

/** The newest signal format this reader reads: 2 is the JSON envelope. Must match `ENVELOPE_FORMAT` of `deliver/reader.rs`. */
const READER_FORMAT = 2;

/** @param {string} signalFile */
function announcementFile(signalFile) {
  return `${signalFile}${READER_SUFFIX}`;
}

/**
 * Announces this reader beside `signalFile`, over the announcement of an earlier reader of this window, and returns what
 * withdraws it. The announcement appears whole or not at all, and only the reader that wrote it withdraws it, as the
 * next one may have started before this one stops. A file that cannot be written leaves `dev` to the older format.
 * @param {string} signalFile
 * @returns {() => void}
 */
function announceReader(signalFile) {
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

module.exports = {
  READER_SUFFIX,
  READER_FORMAT,
  announcementFile,
  announceReader
};
