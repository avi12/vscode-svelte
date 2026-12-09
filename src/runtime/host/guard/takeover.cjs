// @ts-check
// What a handover of the runtime keeps in the ledger, so a failed one is rolled back and the next save retries it
"use strict";
const { isRestart, mergeRestarts, restart, restartOf, RestartReason, SWAP } = require("../changes/plan.cjs");
const { listenForSignals } = require("../signal/signals.cjs");

/** @typedef {import("./ledger.cjs").Ledger} Ledger */
/** @typedef {import("../session.cjs").Change} Change */

/** @param {string} reason */
function keptLine(reason) {
  return `Kept the previous runtime: ${reason}; the next save retries`;
}

/**
 * What the ledger holds of a restart, whichever version of the runtime wrote it: the enum, or the boolean before it.
 * @param {Ledger} ledger
 */
function pendingRestart(ledger) {
  return ledger.restart ?? (ledger.isRestartPending ? restart(RestartReason.REQUESTED) : SWAP);
}

/**
 * The change to hand over: with it, all that changed since the last takeover that held. The change may ask for a
 * restart as the enum or as the boolean an earlier signal sends; the one handed on carries both, so a session of
 * either version reads it.
 * @param {{ ledger: Ledger, change: Change }} parts
 * @returns {Change}
 */
function addPending({ ledger, change }) {
  for (const name of change.modules) {
    ledger.pending.add(name);
  }
  ledger.restart = mergeRestarts({
    first: pendingRestart(ledger),
    second: restartOf(change)
  });
  ledger.isRestartPending = isRestart(ledger.restart);
  return {
    modules: [...ledger.pending],
    isRestartNeeded: ledger.isRestartPending,
    restart: ledger.restart
  };
}

/**
 * What a signal to replace the runtime asks, with a change of the options as a restart for that reason.
 * @param {{ change: { modules?: string[] | undefined, isRestartNeeded?: boolean | undefined } | undefined, isOptionsChanged: boolean }} parts
 * @returns {Change}
 */
function replacement({ change, isOptionsChanged }) {
  const asked = restartOf(change);
  const isRestartForOptions = isOptionsChanged && !isRestart(asked);
  const request = isRestartForOptions ? restart(RestartReason.OPTIONS_CHANGED) : asked;
  return {
    modules: change?.modules ?? [],
    isRestartNeeded: isRestart(request),
    restart: request
  };
}

/** @param {Ledger} ledger */
function settlePending(ledger) {
  ledger.pending.clear();
  ledger.isRestartPending = false;
  ledger.restart = SWAP;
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
            isRestartNeeded: true,
            restart: restart(RestartReason.OPTIONS_CHANGED)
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
            isRestartNeeded: true,
            restart: restart(RestartReason.REQUESTED)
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
  replacement,
  settlePending,
  createDormant
};
