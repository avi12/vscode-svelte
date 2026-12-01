// @ts-check
// What `dev` asks of the running loader for a change its file watcher does not see, such as new dependencies
"use strict";
const { readFileSync, unwatchFile, watchFile } = require("node:fs");
const path = require("node:path");

/** Beside the installed entry, whose folder also holds this runtime. Must match `SIGNAL_FILE` of `protocol.ts`. */
const SIGNAL_FILE = path.resolve(__dirname, "..", "..", "vscode-svelte.signal");
/** How often the file is looked at: polled, since it may not exist yet. */
const POLL_MILLISECONDS = 300;
/** @param {string} file */
function read(file) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

/**
 * Starts the host modules anew for each new signal, such as `reconfigure 1700000000000`; returns what stops listening.
 * @param {object} parts
 * @param {() => void} parts.onReconfigure
 * @param {(message: string) => void} parts.log
 * @param {string} [parts.file]
 */
function listenForSignals({ onReconfigure, log, file = SIGNAL_FILE }) {
  // A signal from before this activation was already obeyed by starting
  let last = read(file);
  function check() {
    const signal = read(file);
    if (signal === last) {
      return;
    }

    last = signal;
    const [name = ""] = signal.split(" ");
    if (name === "reconfigure") {
      log("Starting the host modules anew");
      onReconfigure();
    }
  }
  watchFile(file, { interval: POLL_MILLISECONDS }, check);
  return () => unwatchFile(file, check);
}

module.exports = { listenForSignals };
