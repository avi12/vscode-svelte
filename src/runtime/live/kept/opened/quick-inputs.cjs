// @ts-check
// Quick picks and input boxes. An open one the code does not dispose stays open, with the handlers it has, until it is
// hidden. A `define*` one stays open too, and the command that opened it runs again to set the same box up with the new
// code. One the code disposes during a swap is remembered, and the new code opens it again: by running the command that
// opened it, or, for one opened by `activate`, as the new `activate` shows its own.
"use strict";
const { createStore } = require("../../../swap/kernel.cjs");
const { disposeAll } = require("../../disposables.cjs");
const { createBoxViews, initialStateOf, resetState } = require("./box-view.cjs");
const { restoreRows, shownIn } = require("./shown.cjs");

/** @typedef {import("./shown.cjs").Box} Box */
/** @typedef {import("./shown.cjs").Shown} Shown */
/** @typedef {import("./command-runs.cjs").Run} Run */
/** @typedef {import("./defined-box.cjs").BoxKind} BoxKind */
/**
 * A `define*` box, and what it takes to set it up again.
 * @typedef {{ kind: BoxKind, box: Box, initial: Record<string, unknown> }} Held
 */
/**
 * What a rerun puts back: into the box that is still open, if the new code asks for one of its kind.
 * @typedef {{ shown: Shown, held: Held | undefined }} Restoring
 */
/** @typedef {{ run: Run | undefined, scope: string | undefined, isOpen: boolean, dispose: () => void }} Opened */
/**
 * A box that was open when its code ended it.
 * @typedef {object} Interrupted
 * @property {Run | undefined} run  The command run that opened it
 * @property {Shown} shown  What the user saw in it
 * @property {string | undefined} scope  The entrypoint that opened it
 * @property {Held | undefined} held  The box itself, if it stayed open
 * @property {NodeJS.Immediate | undefined} forgetting  Withdrawn by the end of its generation, so that only a swap's
 *   disposes are remembered
 */
/**
 * @param {object} parts
 * @param {import("./command-runs.cjs").CommandRuns} parts.commandRuns
 * @param {import("../../generation.cjs").Generation} parts.generation
 * @param {import("../../../swap/kernel.cjs").Store} [parts.store]
 */
function createQuickInputs({ commandRuns, generation, store = createStore() }) {
  const { interrupted, standing, records } = store.state({
    name: "boxes",
    create: () => ({
      /** By the command, or the entrypoint for a box no command opened. */
      interrupted: /** @type {Map<string, Interrupted>} */ (new Map()),
      /** The open boxes no command opened. */
      standing: /** @type {Map<Box, { scope: string | undefined, isStale: boolean }>} */ (new Map()),
      records: /** @type {WeakMap<Box, Opened>} */ (new WeakMap())
    })
  });
  const { createBoxView, revoke } = createBoxViews(store);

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
      return /** @type {Restoring | undefined} */ (run.restoring)?.shown;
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

  /** @param {Box} box */
  function closeBox(box) {
    const record = records.get(box);
    if (!record) {
      return;
    }

    record.isOpen = false;
    standing.delete(box);
    record.dispose();
  }

  /** @param {string} key  An interrupted box that no code is going to take */
  function drop(key) {
    const left = interrupted.get(key);
    if (!left) {
      return;
    }

    interrupted.delete(key);
    clearImmediate(left.forgetting);

    if (left.held) {
      closeBox(left.held.box);
    }
  }

  const forgetting = store.delegating({
    name: "boxes.forget",
    implementation: drop
  });

  /**
   * Remembers an open box its code ends, until the end of this turn unless a swap releases it.
   * @param {{ box: Box, held?: Held }} parts
   */
  function interrupt({ box, held }) {
    const record = records.get(box);
    if (!record) {
      return;
    }

    standing.delete(box);
    const key = keyOf(record);
    drop(key);
    interrupted.set(key, {
      run: record.run,
      scope: record.scope,
      shown: shownIn(box),
      held,
      forgetting: setImmediate(forgetting(key))
    });
  }

  const hidden = store.delegating({
    name: "boxes.hidden",
    implementation(/** @type {{ box: Box, record: Opened }} */ { box, record }) {
      record.isOpen = false;
      standing.delete(box);
    }
  });

  const showing = store.delegating({
    name: "boxes.show",
    implementation(/** @type {{ box: any, record: Opened, show: (() => void) | undefined }} */ { box, record, show }) {
      const { run, scope } = record;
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

      record.isOpen = true;

      if (!run) {
        standing.set(box, {
          scope,
          isStale: false
        });
      }

      show?.();
    }
  });

  const disposing = store.delegating({
    name: "boxes.dispose",
    implementation(/** @type {{ box: Box, record: Opened }} */ { box, record }) {
      if (record.isOpen) {
        interrupt({ box });
      }

      closeBox(box);
    }
  });

  /**
   * @template {Box} T
   * @param {T} box  A new one
   * @returns {T}
   */
  function open(box) {
    const show = box.show?.bind(box);
    const dispose = box.dispose.bind(box);
    /** @type {Opened} */
    const record = {
      run: commandRuns.current(),
      scope: generation.currentScope(),
      isOpen: false,
      dispose
    };
    records.set(box, record);
    box.onDidHide?.(
      hidden({
        box,
        record
      })
    );
    Object.defineProperties(box, {
      show: {
        configurable: true,
        value: showing({
          box,
          record,
          show
        })
      },
      dispose: {
        configurable: true,
        value: disposing({
          box,
          record
        })
      }
    });
    return box;
  }

  /**
   * The box that stayed open for this run, as the new set-up starts on it.
   * @param {{ kind: BoxKind, run: Run | undefined }} parts
   */
  function adopt({ kind, run }) {
    const restoring = /** @type {Restoring | undefined} */ (run?.restoring);
    const held = restoring?.held;
    const record = held && records.get(held.box);
    const isAdoptable = restoring && record && held.kind === kind;
    if (!isAdoptable) {
      return undefined;
    }

    // Read now, since the user may have moved since the swap began. The value is in the box already
    restoring.shown = {
      ...shownIn(held.box),
      value: undefined
    };
    restoring.held = undefined;
    record.run = run;
    record.scope = generation.currentScope();
    resetState(held);
    return held;
  }

  const withdrawing = store.delegating({
    name: "boxes.withdraw",
    implementation(
      /** @type {{ run: Run | undefined, held: Held, view: import("./box-view.cjs").View }} */ { run, held, view }
    ) {
      const { box } = held;
      const isKeepable = run !== undefined && records.get(box)?.isOpen === true;
      if (!isKeepable) {
        box.dispose();
        return;
      }

      const errors = revoke(view);
      interrupt({
        box,
        held
      });

      if (errors.length > 0) {
        throw new AggregateError(errors, "Removing the listeners of an open box failed");
      }
    }
  });

  /**
   * A box for a `define*` command: the one still open from before a swap, or a new one.
   * @param {{ kind: BoxKind, create: () => Box }} parts
   * @returns {import("./defined-box.cjs").DefinedBox<Box>}
   */
  function openDefined({ kind, create }) {
    const run = commandRuns.current();
    const adopted = adopt({
      kind,
      run
    });
    const box = adopted?.box ?? open(create());
    const held = adopted ?? {
      kind,
      box,
      initial: initialStateOf(box)
    };
    const { view, record } = createBoxView({
      box,
      isKept: adopted !== undefined
    });
    return {
      box: view,
      withdraw: withdrawing({
        run,
        held,
        view: record
      })
    };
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

  /** @returns {unknown[]} What closing the boxes held for a swap threw */
  function dropAll() {
    const held = [...interrupted.keys()].map(key => ({ dispose: () => drop(key) }));
    return disposeAll(held);
  }

  return {
    open,
    openDefined,
    release,
    reopen,
    dropAll
  };
}

module.exports = { createQuickInputs };
