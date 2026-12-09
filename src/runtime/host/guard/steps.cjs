// @ts-check
// Ending a session, and judging a takeover: both answer with a result, and leave throwing to the guard that tells the loader
"use strict";
const { describeError } = require("../log.cjs");
const { fail, ok, Reason } = require("../state/result.cjs");

/**
 * Runs the steps of ending one after the other; one that throws or answers a failure does not leave the rest running.
 * @param {{ steps: (() => unknown)[], log: (message: string) => void }} parts
 * @returns {Promise<import("../state/result.cjs").Result<undefined>>} A failure when a step failed, after all ran
 */
async function runSteps({ steps, log }) {
  let failures = 0;
  for (const step of steps) {
    try {
      const ended = await step();
      failures += Object(ended).ok === false ? 1 : 0;
    } catch (error) {
      failures += 1;
      log(describeError(error));
    }
  }

  if (failures === 0) {
    return ok(undefined);
  }

  return fail({
    kind: Reason.STOP_FAILED,
    message: `${failures} step(s) of ending the session failed`
  });
}

/**
 * Whether a takeover kept everything the previous session ran.
 * @param {{ discovered: { name: string }[], expected: string[], running: Set<string> }} parts
 * @returns {import("../state/result.cjs").Result<undefined>} A failure naming what did not activate
 */
function checkTakeover({ discovered, expected, running }) {
  const lost = discovered.filter(({ name }) => expected.includes(name) && !running.has(name));
  if (lost.length === 0) {
    return ok(undefined);
  }

  return fail({
    kind: Reason.TAKEOVER_LOST,
    message: `${lost.map(({ name }) => name).join(", ")} did not activate`
  });
}

module.exports = {
  runSteps,
  checkTakeover
};
