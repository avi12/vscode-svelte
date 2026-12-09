// @ts-check
// Looks at a file by polling, since it may not exist yet and a watcher is no one's to rely on: a look is skipped by the
// file's stat, then by a hash of its contents, so what only touched or rewrote it as it was is no change. It requires
// nothing of the runtime, since `vscode-dev` copies it beside the TypeScript proxy
"use strict";
const { createHash } = require("node:crypto");
const nodeFs = require("node:fs");

/** How often a file is looked at. */
const POLL_MILLISECONDS = 300;

/**
 * @typedef {object} FileSystem
 * @property {typeof nodeFs.watchFile} watchFile The watcher by polling
 * @property {typeof nodeFs.unwatchFile} unwatchFile Stops it
 * @property {(file: string) => Buffer} readFileSync What the file holds
 */

/**
 * A hash of what `file` holds; of a file that does not exist, one no content has.
 * @param {{ file: string, read: FileSystem["readFileSync"] }} parts
 */
function digestOf({ file, read }) {
  try {
    return `1${createHash("sha1").update(read(file)).digest("hex")}`;
  } catch {
    return "0";
  }
}

/**
 * Calls `onChange` once for each look at which the file's contents differ from the look before; the first look is
 * the file as it is now.
 * @param {object} parts
 * @param {string} parts.file
 * @param {() => void} parts.onChange
 * @param {number} [parts.interval]
 * @param {boolean} [parts.isPersistent] Whether the process stays alive for it
 * @param {FileSystem} [parts.system] The file system, for a test's
 * @returns {() => void} Stops looking
 */
function pollContents({ file, onChange, interval = POLL_MILLISECONDS, isPersistent = true, system = nodeFs }) {
  let seen = digestOf({
    file,
    read: system.readFileSync
  });
  /** The stat of the last look that read the file: an unchanged one is not read again. */
  let statOf = "";

  /** @param {nodeFs.Stats} stat */
  function listener(stat) {
    const key = `${stat.mtimeMs}:${stat.size}`;
    if (key === statOf) {
      return;
    }

    statOf = key;
    const next = digestOf({
      file,
      read: system.readFileSync
    });
    if (next === seen) {
      return;
    }

    seen = next;
    onChange();
  }

  system.watchFile(
    file,
    {
      interval,
      persistent: isPersistent
    },
    listener
  );
  return () => system.unwatchFile(file, listener);
}

module.exports = {
  POLL_MILLISECONDS,
  pollContents
};
