// @ts-check
// The boxes their code ended while they were open, kept until the next version takes them or nothing will
"use strict";
const { disposeAll } = require("../../disposables.cjs");
const { shownIn } = require("./shown.cjs");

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
 * @param {import("../../../swap/kernel.cjs").Store} parts.store
 */
function createInterruptions({ store }) {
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

  /** @returns {unknown[]} What closing the boxes held for a swap threw */
  function dropAll() {
    const held = [...interrupted.keys()].map(key => ({ dispose: () => drop(key) }));
    return disposeAll(held);
  }

  return {
    interrupted,
    standing,
    records,
    claimShown,
    closeBox,
    interrupt,
    release,
    dropAll
  };
}

module.exports = { createInterruptions };
