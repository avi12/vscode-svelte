// @ts-check
// Quick picks and input boxes. An open one the code does not dispose stays open, with the handlers it has, until it is
// hidden. A `define*` one stays open too, and the command that opened it runs again to set the same box up with the new
// code. One the code disposes during a swap is remembered, and the new code opens it again: by running the command that
// opened it, or, for one opened by `activate`, as the new `activate` shows its own.
"use strict";
const { createStore } = require("../../../swap/kernel.cjs");
const { createBoxViews, initialStateOf, resetState } = require("./box-view.cjs");
const { createInterruptions } = require("./interrupted.cjs");
const { createReopen } = require("./reopen.cjs");
const { restoreRows, shownIn } = require("./shown.cjs");

/** @typedef {import("./interrupted.cjs").Box} Box */
/** @typedef {import("./interrupted.cjs").Run} Run */
/** @typedef {import("./interrupted.cjs").BoxKind} BoxKind */
/** @typedef {import("./interrupted.cjs").Held} Held */
/** @typedef {import("./interrupted.cjs").Restoring} Restoring */
/** @typedef {import("./interrupted.cjs").Opened} Opened */
/**
 * @param {object} parts
 * @param {import("./command-runs.cjs").CommandRuns} parts.commandRuns
 * @param {import("../../generation.cjs").Generation} parts.generation
 * @param {import("../../../swap/kernel.cjs").Store} [parts.store]
 */
function createQuickInputs({ commandRuns, generation, store = createStore() }) {
  const interruptions = createInterruptions({ store });
  const { standing, records, claimShown, closeBox, interrupt, release, dropAll } = interruptions;
  const reopen = createReopen({
    commandRuns,
    interruptions
  });
  const { createBoxView, revoke } = createBoxViews(store);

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

  return {
    open,
    openDefined,
    release,
    reopen,
    dropAll
  };
}

module.exports = { createQuickInputs };
