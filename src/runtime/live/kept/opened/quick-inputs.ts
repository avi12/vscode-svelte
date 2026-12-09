// Quick picks and input boxes. An open one the code does not dispose stays open, with the handlers it has, until it is
// hidden. A `define*` one stays open too, and the command that opened it runs again to set the same box up with the new
// code. One the code disposes during a swap is remembered, and the new code opens it again: by running the command that
// opened it, or, for one opened by `activate`, as the new `activate` shows its own.

import type { Generation } from "#runtime/live/generation/generation.ts";
import { createStore } from "#runtime/swap/kernel.ts";
import type { Store } from "#runtime/swap/kernel.ts";

import { createBoxViews, initialStateOf, resetState } from "./box-view.ts";
import type { View } from "./box-view.ts";
import type { CommandRuns } from "./command-runs.ts";
import type { DefinedBox } from "./defined-box.ts";
import { createInterruptions } from "./interrupted.ts";
import type { Box } from "./interrupted.ts";
import type { Run } from "./interrupted.ts";
import type { BoxKind } from "./interrupted.ts";
import type { Held } from "./interrupted.ts";
import type { Opened } from "./interrupted.ts";
import { createReopen } from "./reopen.ts";
import { restoreRows, shownIn } from "./shown.ts";

/** Keeps quick picks and input boxes open, or opens them again, over a swap. */
export function createQuickInputs({
  commandRuns,
  generation,
  store = createStore()
}: {
  commandRuns: CommandRuns;
  generation: Generation;
  store?: Store;
}) {
  const interruptions = createInterruptions({ store });
  const { standing, records, claimShown, closeBox, interrupt, release, dropAll } = interruptions;
  const reopen = createReopen({
    commandRuns,
    interruptions
  });
  const { createBoxView, revoke } = createBoxViews(store);

  const hidden = store.delegating({
    name: "boxes.hidden",
    implementation({ box, record }: { box: Box; record: Opened }) {
      record.isOpen = false;
      standing.delete(box);
    }
  });

  const showing = store.delegating({
    name: "boxes.show",
    implementation({ box, record, show }: { box: Box; record: Opened; show: (() => void) | undefined }) {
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
    implementation({ box, record }: { box: Box; record: Opened }) {
      if (record.isOpen) {
        interrupt({ box });
      }

      closeBox(box);
    }
  });

  /**
   * Watches a box, so a swap knows whether it is open.
   * @param box - A new one
   */
  function open<T extends Box>(box: T) {
    const show = box.show?.bind(box);
    const dispose = box.dispose.bind(box);

    const record: Opened = {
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

  /** The box that stayed open for this run, as the new set-up starts on it. */
  function adopt({ kind, run }: { kind: BoxKind; run: Run | undefined }) {
    const restoring = run?.restoring;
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
    implementation({ run, held, view }: { run: Run | undefined; held: Held; view: View }) {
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

  /** A box for a `define*` command: the one still open from before a swap, or a new one. */
  function openDefined({ kind, create }: { kind: BoxKind; create: () => Box }) {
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
    const defined: DefinedBox<Box> = {
      box: view,
      withdraw: withdrawing({
        run,
        held,
        view: record
      })
    };
    return defined;
  }

  return {
    open,
    openDefined,
    release,
    reopen,
    dropAll
  };
}
