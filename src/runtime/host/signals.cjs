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

/** The options a signal carries, none when it was only partly written or carries none. @param {string | undefined} json */
function readOptions(json) {
  try {
    return json === undefined ? undefined : Object(JSON.parse(json));
  } catch {
    return undefined;
  }
}

/**
 * Obeys each new signal, such as `reconfigure 1700000000000`, whose next line may hold the loader options as they are
 * now: `reconfigure` starts the host modules anew, `replace` the loader's own runtime. Returns what stops listening.
 * @param {object} parts
 * @param {(options?: object) => void} parts.onReconfigure
 * @param {(options?: object) => void} parts.onReplace
 * @param {(message: string) => void} parts.log
 * @param {string} [parts.file]
 */
function listenForSignals({ onReconfigure, onReplace, log, file = SIGNAL_FILE }) {
  // A signal from before this activation was already obeyed by starting
  let last = read(file);
  function check() {
    const signal = read(file);
    if (signal === last) {
      return;
    }

    last = signal;
    const [head = "", options] = signal.split("\n");
    const [name = ""] = head.split(" ");
    if (name === "reconfigure") {
      log("Starting the host modules anew");
      onReconfigure(readOptions(options));
    }

    if (name === "replace") {
      log("Starting the changed loader");
      onReplace(readOptions(options));
    }
  }
  watchFile(file, { interval: POLL_MILLISECONDS }, check);
  return () => unwatchFile(file, check);
}

module.exports = {
  POLL_MILLISECONDS,
  listenForSignals
};
