// @ts-check
// What `dev` asks of the running loader for a change its file watcher does not see, such as new dependencies
"use strict";
const { appendFileSync, readFileSync, unwatchFile, watchFile } = require("node:fs");
const path = require("node:path");
const { POLL_MILLISECONDS } = require("../../companions/poll-file.cjs");
const { announceReader } = require("./reader-announcement.cjs");

/** Beside the installed entry, whose folder also holds this runtime. Must match `SIGNAL_FILE` of `protocol.ts`. */
const SIGNAL_FILE = path.resolve(__dirname, "..", "..", "..", "vscode-svelte.signal");
/** Where the host reports what a swap left running, beside the signal file. Must match `REPORT_FILE_SUFFIX` of `session/report.rs`. */
const REPORT_FILE = `${SIGNAL_FILE}.report`;
/** @param {string} file */
function read(file) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

/** What a line of a signal carries, none when it was only partly written or carries none. @param {string | undefined} json */
function readJson(json) {
  try {
    return json === undefined ? undefined : Object(JSON.parse(json));
  } catch {
    return undefined;
  }
}

/**
 * What a signal file says, from either of its formats: the envelope `{ name, millis, options, change }` as one line of
 * JSON, or the older lines `name millis`, the options, then the change. A `change` of the envelope is `{ kind: "swap",
 * modules }` or `{ kind: "restart", reason, modules }`; it reads as the older `{ modules, isRestartNeeded }`. None
 * when the file is only partly written.
 * @param {string} signal
 * @returns {{ name: string, options?: object | undefined, change?: { modules?: string[] | undefined, isRestartNeeded?: boolean | undefined } | undefined } | undefined}
 */
function parseSignal(signal) {
  if (!signal.trimStart().startsWith("{")) {
    const [head = "", options, change] = signal.split("\n");
    const [name = ""] = head.split(" ");
    return {
      name,
      options: readJson(options),
      change: readJson(change)
    };
  }

  const envelope = readJson(signal);
  if (envelope === undefined || typeof envelope.name !== "string") {
    return undefined;
  }

  const { change } = envelope;
  return {
    name: envelope.name,
    options: typeof envelope.options === "object" ? (envelope.options ?? undefined) : undefined,
    change:
      typeof change === "object" && change !== null
        ? {
            modules: Array.isArray(change.modules) ? change.modules : undefined,
            isRestartNeeded: change.kind === "restart"
          }
        : undefined
  };
}

/**
 * Obeys each new signal, such as `reconfigure`, which may carry the loader options as they are now: `reconfigure`
 * starts the host modules anew, `replace` the loader's own runtime, whose change says what of it changed. Returns what
 * stops listening, which answers the signal obeyed last. While it listens, the reader announces beside the file which
 * formats it reads, for `dev` to choose by.
 * @param {object} parts
 * @param {(options?: object) => void} parts.onReconfigure
 * @param {(options?: object, change?: { modules?: string[] | undefined, isRestartNeeded?: boolean | undefined }) => void} parts.onReplace
 * @param {(message: string) => void} parts.log
 * @param {string} [parts.file]
 * @param {string} [parts.seen]  The one an earlier listener obeyed last; without it, the one there now
 */
function listenForSignals({ onReconfigure, onReplace, log, file = SIGNAL_FILE, seen }) {
  // A signal from before this activation was already obeyed by starting
  let last = seen ?? read(file);
  function check() {
    const signal = read(file);
    if (signal === last) {
      return;
    }

    const parsed = parseSignal(signal);
    // Half written: the next look reads the rest
    if (parsed === undefined) {
      return;
    }

    last = signal;
    const { name, options, change } = parsed;
    if (name === "reconfigure") {
      log("Starting the host modules anew");
      onReconfigure(options);
    }

    if (name === "replace") {
      log("Starting the changed loader");
      onReplace(options, change);
    }
  }
  watchFile(file, { interval: POLL_MILLISECONDS }, check);
  // One written since the earlier listener stopped
  check();
  const withdraw = announceReader(file);
  return () => {
    withdraw();
    unwatchFile(file, check);
    return last;
  };
}

/**
 * What the host tells `dev` about a swap, one JSON object a line: which operations it left running, and when one ends.
 * `dev` only reads it.
 * @param {{ file: string }} parts Where the lines go
 * @returns {(line: object) => void} Appends one line; never throws
 */
function createReporter({ file }) {
  return line => {
    try {
      appendFileSync(
        file,
        `${JSON.stringify(line)}
`
      );
    } catch {
      // Reporting is for the dev's eyes; the swap does not depend on it
    }
  };
}

module.exports = {
  createReporter,
  POLL_MILLISECONDS,
  REPORT_FILE,
  parseSignal,
  listenForSignals
};
