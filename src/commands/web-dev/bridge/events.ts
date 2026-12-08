// What the loader hears from the bridge when it asks for the next event, held until there is one
import { EVENT, planKey } from "#runtime/web/protocol.cjs";
import type { BridgeEvent } from "#runtime/web/protocol.cjs";

/** How long a request for the next event is held. */
const HOLD_MILLISECONDS = 20_000;
/** How long after its last request the loader still counts as there. */
const PRESENT_MILLISECONDS = 30_000;

/** Queues what changed for the loader. `entrypoints` lists those there are now. */
export function createEventQueue({
  plan: initialPlan,
  entrypoints
}: {
  plan: string;
  entrypoints: () => BridgeEvent["entrypoints"];
}) {
  let plan = initialPlan;
  let isPlanChanged = false;
  let epoch = Date.now();
  let seenAt = 0;
  let command:
    | {
        ids: string[];
        done: () => void;
        isSent: boolean;
      }
    | undefined;
  let waiting: (() => void) | undefined;
  const runtimeChanges = new Set<string>();
  const bundles = new Set<string>();
  const assets = new Set<string>();

  function wake() {
    waiting?.();
  }

  function applied() {
    command?.done();
    command = undefined;
  }

  function emptyEvent(type: BridgeEvent["type"]) {
    return {
      type,
      epoch,
      ids: [],
      entrypoints: []
    } satisfies BridgeEvent;
  }

  function eventNow(heldPlan: string) {
    if (bundles.size > 0) {
      const ids = [...bundles];
      bundles.clear();
      return {
        ...emptyEvent(EVENT.BUNDLES),
        ids
      };
    }

    if (assets.size > 0) {
      const ids = [...assets];
      assets.clear();
      return {
        ...emptyEvent(EVENT.ASSETS),
        ids
      };
    }

    const isPlanUnknown = isPlanChanged || heldPlan !== planKey(plan);
    if (isPlanUnknown) {
      isPlanChanged = false;
      return emptyEvent(EVENT.PLAN);
    }

    if (runtimeChanges.size > 0) {
      const ids = [...runtimeChanges];
      runtimeChanges.clear();
      return {
        ...emptyEvent(EVENT.RUNTIME),
        ids
      };
    }

    if (!command || command.isSent) {
      return undefined;
    }

    command.isSent = true;
    return {
      type: EVENT.UPDATE,
      epoch,
      ids: command.ids,
      entrypoints: entrypoints()
    };
  }

  return {
    wake,
    /** The loader applied the edits it was sent. */
    applied,
    get epoch() {
      return epoch;
    },
    /** Notes that the loader is there. */
    seen() {
      seenAt = Date.now();
    },
    /** Every module is stale from now on. */
    reset() {
      epoch += 1;
      applied();
    },
    /** Resolves once the loader applied the edits; at once when no loader is there to. */
    edited(ids: string[]) {
      const isPresent = Date.now() - seenAt < PRESENT_MILLISECONDS;
      if (!isPresent) {
        return Promise.resolve();
      }

      const { promise, resolve } = Promise.withResolvers<void>();
      command = {
        ids,
        done: resolve,
        isSent: false
      };
      wake();
      return promise;
    },
    planned(nextPlan: string) {
      if (nextPlan !== plan) {
        plan = nextPlan;
        isPlanChanged = true;
        wake();
      }
    },
    bundled(files: readonly string[]) {
      for (const file of files) {
        bundles.add(file);
      }
      wake();
    },
    assetsChanged(files: readonly string[]) {
      for (const file of files) {
        assets.add(file);
      }
      wake();
    },
    runtimeChanged(modules: Iterable<string>) {
      for (const name of modules) {
        runtimeChanges.add(name);
      }
      wake();
    },
    /** The next event for a loader that knows the epoch `known` and holds the plan `heldPlan`. */
    async next({ known, heldPlan, settled }: { known: number; heldPlan: string; settled: () => Promise<void> }) {
      await settled();

      if (known !== epoch) {
        return emptyEvent(EVENT.RESET);
      }

      const ready = eventNow(heldPlan);
      if (ready) {
        return ready;
      }

      const { promise, resolve } = Promise.withResolvers<void>();
      // A newer request takes the older one's place
      wake();
      waiting = resolve;
      const timer = setTimeout(resolve, HOLD_MILLISECONDS);
      await promise;
      clearTimeout(timer);
      await settled();
      return known === epoch ? (eventNow(heldPlan) ?? emptyEvent(EVENT.IDLE)) : emptyEvent(EVENT.RESET);
    }
  };
}

/** What {@link createEventQueue} gives. */
export type EventQueue = ReturnType<typeof createEventQueue>;
