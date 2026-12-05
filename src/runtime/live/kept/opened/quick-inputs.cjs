// @ts-check
// Quick picks and input boxes. An open one the code does not dispose stays open, with the handlers it has, until it is
// hidden. One the code disposes during a swap, as `define*` boxes are, is remembered, and the new code opens it again:
// by running the command that opened it, or, for one opened by `activate`, as the new `activate` shows its own.
"use strict";

/**
 * What is read and restored of a quick pick or an input box.
 * @typedef {import("../../disposables.cjs").Disposable & {
 *   value?: string,
 *   items?: readonly import("vscode").QuickPickItem[],
 *   canSelectMany?: boolean,
 *   activeItems?: readonly import("vscode").QuickPickItem[],
 *   selectedItems?: readonly import("vscode").QuickPickItem[],
 *   show?(): void,
 *   onDidHide?(listener: () => void): unknown
 * }} Box
 */
/**
 * What the user saw in an open box.
 * @typedef {{ value: string | undefined, active: string[], selected: string[] }} Shown
 */
/** @typedef {import("./command-runs.cjs").Run} Run */
/**
 * A box that was open when it was disposed.
 * @typedef {object} Interrupted
 * @property {Run | undefined} run  The command run that opened it
 * @property {Shown} shown  What the user saw in it
 * @property {string | undefined} scope  The entrypoint that opened it
 * @property {NodeJS.Immediate | undefined} forgetting  Withdrawn by the end of its generation, so that only a swap's
 *   disposes are remembered
 */
/**
 * What names a row across versions, whose item objects differ.
 * @param {import("vscode").QuickPickItem} item
 */
function rowOf({ label, description, detail }) {
  return JSON.stringify([label, description, detail]);
}

/**
 * Puts the user back on the rows they were on, among the items the box has now.
 * @param {{ box: Box, shown: Shown }} parts
 */
function restoreRows({ box, shown }) {
  const { items } = box;
  if (items === undefined) {
    return;
  }

  /** @param {string[]} rows */
  function itemsOf(rows) {
    return (items ?? []).filter(item => rows.includes(rowOf(item)));
  }

  // Only a multi-select has a selection to keep: selecting in any other quick pick is picking
  if (box.canSelectMany === true) {
    box.selectedItems = itemsOf(shown.selected);
  }

  const active = itemsOf(shown.active);
  if (active.length > 0) {
    box.activeItems = active;
  }
}

/**
 * @param {object} parts
 * @param {import("./command-runs.cjs").CommandRuns} parts.commandRuns
 * @param {import("../../generation.cjs").Generation} parts.generation
 */
function createQuickInputs({ commandRuns, generation }) {
  /** By the command, or the entrypoint for a box no command opened. @type {Map<string, Interrupted>} */
  const interrupted = new Map();
  /** The open boxes no command opened. @type {Map<Box, { scope: string | undefined, isStale: boolean }>} */
  const standing = new Map();

  /** @param {Box} box */
  function shownIn(box) {
    return {
      value: box.value,
      active: (box.activeItems ?? []).map(rowOf),
      selected: (box.selectedItems ?? []).map(rowOf)
    };
  }

  /** @param {{ run: Run | undefined, scope: string | undefined }} parts */
  function keyOf({ run, scope }) {
    return JSON.stringify(run ? ["command", run.command] : ["scope", scope]);
  }

  /**
   * What to put into a box about to show, which is the first one of its command run or `activate`.
   * @param {{ box: Box, run: Run | undefined, scope: string | undefined }} parts
   */
  function claimShown({ box, run, scope }) {
    if (run) {
      if (run.restored) {
        return undefined;
      }

      run.restored = box;
      return /** @type {Shown | undefined} */ (run.restoring);
    }

    const key = keyOf({
      run: undefined,
      scope
    });
    const left = interrupted.get(key);
    const isReleased = left !== undefined && left.forgetting === undefined;
    if (!isReleased) {
      // One still open from the generation before hides as this one shows
      const [previous] = [...standing].find(([, opened]) => opened.isStale && opened.scope === scope) ?? [];
      if (!previous) {
        return undefined;
      }

      standing.delete(previous);
      return shownIn(previous);
    }

    interrupted.delete(key);
    return left.shown;
  }

  /**
   * @template {Box} T
   * @param {T} box  A new one
   * @returns {T}
   */
  function open(box) {
    const run = commandRuns.current();
    const scope = generation.currentScope();
    const show = box.show?.bind(box);
    const dispose = box.dispose.bind(box);
    let isOpen = false;
    box.onDidHide?.(() => {
      isOpen = false;
      standing.delete(box);
    });
    Object.defineProperties(box, {
      show: {
        configurable: true,
        value() {
          const shown = claimShown({
            box,
            run,
            scope
          });
          if (shown) {
            if (shown.value !== undefined) {
              box.value = shown.value;
            }

            restoreRows({
              box,
              shown
            });
          }

          isOpen = true;

          if (!run) {
            standing.set(box, {
              scope,
              isStale: false
            });
          }

          show?.();
        }
      },
      dispose: {
        configurable: true,
        value() {
          if (isOpen) {
            isOpen = false;
            standing.delete(box);
            const key = keyOf({
              run,
              scope
            });
            interrupted.set(key, {
              run,
              scope,
              shown: shownIn(box),
              forgetting: setImmediate(() => interrupted.delete(key))
            });
          }

          dispose();
        }
      }
    });
    return box;
  }

  /**
   * An entrypoint's generation ended, or every one with no `scope`: its disposed boxes are the next one's to open.
   * @param {string} [scope]
   */
  function release(scope) {
    for (const opened of standing.values()) {
      const isEnded = scope === undefined || opened.scope === scope;
      if (isEnded) {
        opened.isStale = true;
      }
    }
    for (const left of interrupted.values()) {
      const isEnded = scope === undefined || left.scope === scope;
      if (isEnded) {
        clearImmediate(left.forgetting);
        left.forgetting = undefined;
      }
    }
  }

  /**
   * Runs the command of each interrupted box again, with what the user had in it. Not awaited: a command may wait for
   * the user.
   * @returns {unknown[]} The errors the commands threw right away
   */
  function reopen() {
    /** @type {unknown[]} */
    const errors = [];
    const left = [...interrupted.values()].filter(({ forgetting }) => forgetting === undefined);
    interrupted.clear();
    for (const { run: origin, shown } of left) {
      if (!origin) {
        continue;
      }

      try {
        const again = commandRuns.rerun({
          origin,
          restoring: shown
        });
        // Items that arrive later get the user's rows once the command's promise settles
        Promise.resolve(again?.result).then(
          () => {
            if (again?.run.restored) {
              restoreRows({
                box: /** @type {Box} */ (again.run.restored),
                shown
              });
            }
          },
          error => console.error(`Reopening ${origin.command} failed`, error)
        );
      } catch (error) {
        errors.push(error);
      }
    }
    return errors;
  }

  return {
    open,
    release,
    reopen
  };
}

module.exports = { createQuickInputs };
