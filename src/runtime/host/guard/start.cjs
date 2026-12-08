// @ts-check
// A session's start, made safe: it runs its own modules, and what fails is cleaned up, then rolled back or waited out
"use strict";
const { OUTPUT_CHANNEL_NAME } = require("../core.cjs");
const { describeError } = require("../log.cjs");
const { ledgerOf } = require("./ledger.cjs");
const { createDormant, keptLine } = require("./takeover.cjs");

/** @typedef {import("../session.cjs").Startup} Startup */
/** @typedef {import("../session.cjs").Session} Session */
/**
 * @typedef {object} Guarded What the guard gives a start besides the loader's own
 * @property {boolean} isTakeover  Whether it takes over from a running session
 * @property {import("./ledger.cjs").Ledger} ledger  What outlives every version of the runtime
 * @property {{ last: string | undefined }} failure  What failed last, for the one line a takeover says
 */

/**
 * Starts the entrypoints, or takes over those the previous session left running. A takeover that fails throws, so the
 * loader starts the previous version again; a start with nothing to fall back to answers a session that waits for the
 * next change.
 * @param {object} parts
 * @param {{ adopt(): void }} parts.graph  The modules of the session
 * @param {(startup: Startup & Guarded) => Promise<Session>} parts.startSession
 * @returns {(startup: Startup) => Promise<Session>}
 */
function guardStart({ graph, startSession }) {
  return async function start(startup) {
    // Whatever loaded since, this session runs its own modules
    graph.adopt();
    const isTakeover = "handed" in startup;
    const { handed } = startup;
    const discard = handed?.discard;
    const ledger = ledgerOf(startup.options.root);
    /** @type {Guarded["failure"]} */
    const failure = { last: undefined };
    try {
      return await startSession({
        ...startup,
        isTakeover,
        ledger,
        failure
      });
    } catch (error) {
      // What was handed over still holds its commands and views, which what starts next registers again
      try {
        await discard?.();
      } catch (discardError) {
        handed?.output.appendLine(describeError(discardError));
      }

      const [reason = ""] = String(Object(error).message ?? error).split("\n");
      if (isTakeover) {
        const detail = failure.last ? ` (${failure.last})` : "";
        ledger.notice = keptLine(reason + detail);
        throw error;
      }

      return createDormant({
        startup,
        ledger,
        vscode: require("vscode"),
        outputName: OUTPUT_CHANNEL_NAME,
        reason: describeError(error)
      });
    }
  };
}

module.exports = { guardStart };
