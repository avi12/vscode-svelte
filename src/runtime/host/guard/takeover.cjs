// @ts-check
// What a handover of the runtime keeps in the ledger, so a failed one is rolled back and the next save retries it
"use strict";
const { listenForSignals } = require("../signals.cjs");

/** @typedef {import("./ledger.cjs").Ledger} Ledger */
/** @typedef {import("../session.cjs").Change} Change */

/** @param {string} reason */
function keptLine(reason) {
  return `Kept the previous runtime: ${reason}; the next save retries`;
}

/**
 * The change to hand over: with it, all that changed since the last takeover that held.
 * @param {{ ledger: Ledger, change: Change }} parts
 * @returns {Change}
 */
function addPending({ ledger, change }) {
  for (const name of change.modules) {
    ledger.pending.add(name);
  }
  ledger.isRestartPending ||= change.isRestartNeeded;
  return {
    modules: [...ledger.pending],
    isRestartNeeded: ledger.isRestartPending
  };
}

/** @param {Ledger} ledger */
function settlePending(ledger) {
  ledger.pending.clear();
  ledger.isRestartPending = false;
}

/**
 * What the loader says of a runtime it could not load, as one line.
 * @param {string} message
 */
function loaderLine(message) {
  const [head = "", reason] = message.split("\n");
  const isLoadFailure = head.startsWith("Could not apply the changed loader") && reason !== undefined;
  return isLoadFailure ? keptLine(reason) : message;
}

/**
 * A session that runs nothing and only waits for the next change of the runtime, for one that could not start at all.
 * @param {object} parts
 * @param {import("../session.cjs").Startup} parts.startup
 * @param {Ledger} parts.ledger
 * @param {typeof import("vscode")} parts.vscode
 * @param {string} parts.outputName
 * @param {string} parts.reason
 * @returns {import("../session.cjs").Session}
 */
function createDormant({ startup: { options, replace }, ledger, vscode, outputName, reason }) {
  const output = vscode.window.createOutputChannel(outputName);
  /** @param {string} message */
  function log(message) {
    output.appendLine(loaderLine(message));
  }

  if (ledger.notice) {
    log(ledger.notice);
    ledger.notice = undefined;
  }

  log(`Waiting for the next save, as the extension could not start\n${reason}`);
  const stopListening = listenForSignals({
    seen: ledger.seenSignal,
    onReconfigure(next) {
      Object.assign(options, next);
      replace(
        addPending({
          ledger,
          change: {
            modules: [],
            isRestartNeeded: true
          }
        })
      );
    },
    onReplace(next, change) {
      Object.assign(options, next);
      replace(
        addPending({
          ledger,
          change: {
            modules: change?.modules ?? [],
            isRestartNeeded: true
          }
        })
      );
    },
    log
  });
  async function stop() {
    ledger.seenSignal = stopListening();
    output.dispose();
  }
  return {
    log,
    stop,
    async release() {
      await stop();
      return undefined;
    }
  };
}

module.exports = {
  keptLine,
  loaderLine,
  addPending,
  settlePending,
  createDormant
};
