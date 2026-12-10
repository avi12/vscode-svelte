// The boxes their code ended while they were open, kept until the next version takes them or nothing will

import { disposeAll } from "#runtime/live/generation/disposables.ts";
import type { Store } from "#runtime/swap/kernel.ts";

import type { Run } from "./command-runs.ts";
import type { BoxKind } from "./defined-box.ts";
import { shownIn } from "./shown.ts";
import type { Box } from "./shown.ts";
import type { Shown } from "./shown.ts";

declare module "#runtime/swap/kept-states.ts" {
  interface KeptStates {
    boxes: {
      interrupted: Map<string, Interrupted>;
      standing: Map<
        Box,
        {
          scope: string | undefined;
          isStale: boolean;
        }
      >;
      records: WeakMap<Box, Opened>;
    };
  }
}

export type { Box };

export type { Run };

export type { BoxKind };
/** A `define*` box, and what it takes to set it up again. */
export interface Held {
  kind: BoxKind;
  box: Box;
  initial: Record<string, unknown>;
}
/** What a rerun puts back: into the box that is still open, if the new code asks for one of its kind. */
export interface Restoring {
  shown: Shown;
  held: Held | undefined;
}
/** What is known of a box that was opened. */
export interface Opened {
  run: Run | undefined;
  scope: string | undefined;
  isOpen: boolean;
  dispose: () => void;
}
/** A box that was open when its code ended it. */
interface Interrupted {
  /** The command run that opened it */
  run: Run | undefined;
  /** What the user saw in it */
  shown: Shown;
  /** The entrypoint that opened it */
  scope: string | undefined;
  /** The box itself, if it stayed open */
  held: Held | undefined;
  /**
   * Withdrawn by the end of its generation, so that only a swap's
   * disposes are remembered
   */
  forgetting: NodeJS.Immediate | undefined;
}

/** Remembers the boxes a swap closes or leaves open. */
export function createInterruptions({ store }: { store: Store }) {
  const { interrupted, standing, records } = store.state({
    name: "boxes",
    create: () => ({
      /** By the command, or the entrypoint for a box no command opened. */
      interrupted: new Map<string, Interrupted>(),
      /** The open boxes no command opened. */
      standing: new Map<
        Box,
        {
          scope: string | undefined;
          isStale: boolean;
        }
      >(),
      records: new WeakMap<Box, Opened>()
    })
  });

  function keyOf({ run, scope }: { run: Run | undefined; scope: string | undefined }) {
    return JSON.stringify(run ? ["command", run.command] : ["scope", scope]);
  }

  /** What to put into a box about to show, which is the first one of its command run or `activate`. */
  function claimShown({ box, run, scope }: { box: Box; run: Run | undefined; scope: string | undefined }) {
    if (run) {
      if (run.restored) {
        return undefined;
      }

      run.restored = box;
      return run.restoring?.shown;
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

  function closeBox(box: Box) {
    const record = records.get(box);
    if (!record) {
      return;
    }

    record.isOpen = false;
    standing.delete(box);
    record.dispose();
  }

  /**
   * Forgets an interrupted box and closes it.
   * @param key - An interrupted box that no code is going to take
   */
  function drop(key: string) {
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

  /** Remembers an open box its code ends, until the end of this turn unless a swap releases it. */
  function interrupt({ box, held }: { box: Box; held?: Held }) {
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
   */
  function release(scope?: string) {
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
   * Closes the boxes held for a swap.
   * @returns What closing them threw
   */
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
