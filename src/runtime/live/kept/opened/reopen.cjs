// @ts-check
// Opens the interrupted boxes again, by running the commands that opened them
"use strict";
const { restoreRows } = require("./shown.cjs");

/** @typedef {import("./interrupted.cjs").Box} Box */
/** @typedef {import("./interrupted.cjs").Run} Run */
/** @typedef {import("./interrupted.cjs").Held} Held */
/** @typedef {import("./interrupted.cjs").Restoring} Restoring */
/**
 * @param {object} parts
 * @param {import("./command-runs.cjs").CommandRuns} parts.commandRuns
 * @param {ReturnType<typeof import("./interrupted.cjs").createInterruptions>} parts.interruptions
 */
function createReopen({ commandRuns, interruptions }) {
  const { interrupted, records, closeBox } = interruptions;

  /**
   * Runs the command of an interrupted box again. Not awaited: a command may wait for the user.
   * @param {{ origin: Run, restoring: Restoring }} parts
   */
  function runAgain({ origin, restoring }) {
    const again = commandRuns.rerun({
      origin,
      restoring
    });
    // Items that arrive later get the user's rows once the command's promise settles
    Promise.resolve(again?.result).then(
      () => {
        if (again?.run.restored) {
          restoreRows({
            box: /** @type {Box} */ (again.run.restored),
            shown: restoring.shown
          });
        }
      },
      error => console.error(`Reopening ${origin.command} failed`, error)
    );
  }

  /**
   * Runs the command of each interrupted box again: on the box itself if it stayed open, else with what the user had in
   * it. A box the user closed meanwhile stays closed.
   * @returns {unknown[]} The errors the commands threw right away
   */
  function reopen() {
    /** @type {unknown[]} */
    const errors = [];
    const left = [...interrupted].filter(([, { forgetting }]) => forgetting === undefined);
    for (const [key, { run: origin, shown, held }] of left) {
      interrupted.delete(key);
      const record = held && records.get(held.box);
      const isDismissed = record?.isOpen === false;
      /** @type {Restoring} */
      const restoring = {
        shown,
        held: isDismissed ? undefined : held
      };
      try {
        if (origin && !isDismissed) {
          runAgain({
            origin,
            restoring
          });
        }
      } catch (error) {
        errors.push(error);
      } finally {
        // Still there if the new code did not take it
        if (isDismissed || restoring.held) {
          closeBox(/** @type {Held} */ (held).box);
        }
      }
    }
    return errors;
  }

  return reopen;
}

module.exports = { createReopen };
