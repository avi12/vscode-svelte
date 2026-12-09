// Opens the interrupted boxes again, by running the commands that opened them

import type { CommandRuns } from "./command-runs.ts";
import type { Box } from "./interrupted.ts";
import type { Run } from "./interrupted.ts";
import type { Held } from "./interrupted.ts";
import type { Restoring } from "./interrupted.ts";
import type { createInterruptions } from "./interrupted.ts";
import { restoreRows } from "./shown.ts";

/**
 *
 */
export function createReopen({
  commandRuns,
  interruptions
}: {
  commandRuns: CommandRuns;
  interruptions: ReturnType<typeof createInterruptions>;
}) {
  const { interrupted, records, closeBox } = interruptions;

  /** Runs the command of an interrupted box again. Not awaited: a command may wait for the user. */
  function runAgain({ origin, restoring }: { origin: Run; restoring: Restoring }) {
    const again = commandRuns.rerun({
      origin,
      restoring
    });
    // Items that arrive later get the user's rows once the command's promise settles
    Promise.resolve(again?.result).then(
      () => {
        if (again?.run.restored) {
          restoreRows({
            box: again.run.restored as Box,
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
   * @returns The errors the commands threw right away
   */
  function reopen() {
    const errors: unknown[] = [];
    const left = [...interrupted].filter(([, { forgetting }]) => forgetting === undefined);
    for (const [key, { run: origin, shown, held }] of left) {
      interrupted.delete(key);
      const record = held && records.get(held.box);
      const isDismissed = record?.isOpen === false;

      const restoring: Restoring = {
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
          closeBox((held as Held).box);
        }
      }
    }
    return errors;
  }

  return reopen;
}
