// The pure core of the swapper: `step({ state, event })` answers the next state and the effects to run, as data.
// `ENTRY_MOVES` and `EDIT_MOVES` in `states.cjs` stay the one list of legal moves; a move they refuse becomes a `Log`
// effect, as the swapper always logged it and went on. `planSwap` decides what a batch does; `step` carries it out

import { PlanKind } from "../../changes/plan.ts";
import { EDIT_MOVES, EditStatus, ENTRY_MOVES, EntryStatus } from "../states.ts";
import { SwapperEffect, SwapperEvent } from "./names.ts";
import type { SwapperEffectData } from "./names.ts";

export type { SwapperEffectData };
import type { SwapperStepState } from "./names.ts";
import type { SwapperEventData } from "./names.ts";

export type { SwapperEventData };
interface Stepped {
  state: SwapperStepState;
  effects: SwapperEffectData[];
}

function copy(state: SwapperStepState) {
  return {
    ...state,
    entries: new Map(state.entries),
    edits: new Map(state.edits)
  };
}

/**
 * Moves an entrypoint's status along its table, in the copy; a refused move is a log line and leaves it be.
 * @returns The log of a refusal, else nothing
 */
function moveEntry({
  state,
  name,
  to
}: {
  state: SwapperStepState;
  name: string;
  to: import("../states.ts").Status;
}): SwapperEffectData[] {
  const from = state.entries.get(name);
  const isLegal = from === undefined ? to === EntryStatus.LOADING : ENTRY_MOVES[from].includes(to);
  if (!isLegal) {
    return [
      {
        type: SwapperEffect.LOG,
        message: `${name} cannot go from ${from ?? "absent"} to ${to}`
      }
    ];
  }

  state.entries.set(name, to);
  return [];
}

function moveEdit({
  state,
  id,
  to
}: {
  state: SwapperStepState;
  id: string;
  to: import("../states.ts").EditState;
}): SwapperEffectData[] {
  const from = state.edits.get(id);
  const isLegal = from === undefined ? to === EditStatus.PENDING : EDIT_MOVES[from].includes(to);
  if (!isLegal) {
    return [
      {
        type: SwapperEffect.LOG,
        message: `The edit ${id} cannot go from ${from ?? "absent"} to ${to}`
      }
    ];
  }

  state.edits.set(id, to);
  return [];
}

/** @returns The keys at `status` */
function keysAt({ map, status }: { map: Map<string, string>; status: string }): string[] {
  return [...map].filter(([, value]) => value === status).map(([key]) => key);
}

function markStale({ state, names }: { state: SwapperStepState; names: string[] }): SwapperEffectData[] {
  return names
    .filter(name => state.entries.has(name) && state.entries.get(name) !== EntryStatus.STALE)
    .flatMap(name =>
      moveEntry({
        state,
        name,
        to: EntryStatus.STALE
      })
    );
}

function stopEffects(name: string) {
  return [
    {
      type: SwapperEffect.STOP_ENTRY,
      name
    },
    {
      type: SwapperEffect.LOG,
      message: `Removed the entrypoint ${name}`
    }
  ];
}

function planned({ state, event }: { state: SwapperStepState; event: SwapperEventData }): SwapperEffectData[] {
  const { plan } = event;
  if (plan === undefined || plan.kind !== PlanKind.SWAP || plan.isNoop) {
    return [];
  }

  const stops = plan.stop ?? [];
  const starts = (plan.start ?? []).map(({ name }) => name);
  const stopping = stops.flatMap(name => {
    state.entries.delete(name);
    return stopEffects(name);
  });
  return [
    {
      type: SwapperEffect.INVALIDATE,
      ids: plan.invalidate ?? []
    },
    ...stopping,
    ...markStale({
      state,
      names: starts
    }),
    {
      type: SwapperEffect.START_ALL,
      names: starts
    }
  ];
}

function settled({ state, event }: { state: SwapperStepState; event: SwapperEventData }): SwapperEffectData[] {
  const { ids = [], isStarted = false, hasStale = false } = event;
  if (isStarted) {
    for (const id of keysAt({
      map: state.edits,
      status: EditStatus.FAILED
    })) {
      state.edits.delete(id);
    }
  } else {
    for (const id of ids) {
      state.edits.set(id, EditStatus.FAILED);
    }
  }

  return [
    {
      type: SwapperEffect.ADOPT_VIEWS
    },
    ...(isStarted && hasStale
      ? [
          {
            type: SwapperEffect.REPORT_SWAP
          }
        ]
      : [])
  ];
}

function retry({ state, event }: { state: SwapperStepState; event: SwapperEventData }): SwapperEffectData[] {
  const { owners = [], discovered = [] } = event;
  const names = new Set([
    ...owners,
    ...keysAt({
      map: state.entries,
      status: EntryStatus.FAILED
    })
  ]);
  if (names.size === 0) {
    return [];
  }

  return [
    {
      type: SwapperEffect.START_ALL,
      names: discovered.filter(name => names.has(name))
    },
    {
      type: SwapperEffect.ADOPT_VIEWS
    }
  ];
}

function reconfigure({ state, event }: { state: SwapperStepState; event: SwapperEventData }): SwapperEffectData[] {
  if (event.isClosed) {
    state.isReconfigureNeeded = true;
    return [];
  }

  state.isReconfigureNeeded = false;
  return [
    {
      type: SwapperEffect.REPLACE_RUNNER,
      onError: "Kept the running configuration: the changed one failed to apply"
    }
  ];
}

function edit({ state, event }: { state: SwapperStepState; event: SwapperEventData }): SwapperEffectData[] {
  return (event.ids ?? [])
    .filter(id => state.edits.get(id) !== EditStatus.PENDING)
    .flatMap(id =>
      moveEdit({
        state,
        id,
        to: EditStatus.PENDING
      })
    );
}

function startAllThenAdopt(event: SwapperEventData) {
  return [
    {
      type: SwapperEffect.START_ALL,
      names: event.discovered ?? []
    },
    {
      type: SwapperEffect.ADOPT_VIEWS
    }
  ];
}

/**
 *
 */
export function step({ state: current, event }: { state: SwapperStepState; event: SwapperEventData }): Stepped {
  const state = copy(current);
  const { name = "" } = event;

  let effects: SwapperEffectData[] = [];
  switch (event.type) {
    case SwapperEvent.EDIT:
      effects = edit({
        state,
        event
      });
      break;
    case SwapperEvent.FLUSH: {
      const ids = keysAt({
        map: state.edits,
        status: EditStatus.PENDING
      });
      for (const id of ids) {
        state.edits.delete(id);
      }

      effects = [
        {
          type: SwapperEffect.PLAN,
          ids
        }
      ];
      break;
    }
    case SwapperEvent.PLANNED:
      effects = planned({
        state,
        event
      });
      break;
    case SwapperEvent.STALE:
      effects = markStale({
        state,
        names: event.names ?? []
      });
      break;
    case SwapperEvent.START:
      effects = [
        ...moveEntry({
          state,
          name,
          to: EntryStatus.LOADING
        }),
        {
          type: SwapperEffect.IMPORT_ENTRY,
          name,
          onError: `Kept the running version of ${name}: the edit failed to load`
        }
      ];
      break;
    case SwapperEvent.LOADED:
      effects = moveEntry({
        state,
        name,
        to: EntryStatus.RUNNING
      });
      break;
    case SwapperEvent.LOAD_FAILED:
      effects = moveEntry({
        state,
        name,
        to: EntryStatus.FAILED
      });
      break;
    case SwapperEvent.SETTLED:
      effects = settled({
        state,
        event
      });
      break;
    case SwapperEvent.STOP:
      state.entries.delete(name);
      effects = stopEffects(name);
      break;
    case SwapperEvent.RETRY:
      effects = retry({
        state,
        event
      });
      break;
    case SwapperEvent.RECONFIGURE:
      effects = reconfigure({
        state,
        event
      });
      break;
    case SwapperEvent.RUNNER_REPLACED:
      state.edits.clear();
      effects = [...startAllThenAdopt(event), { type: SwapperEffect.REPORT_RECONFIGURED }];
      break;
    case SwapperEvent.BOOT:
      effects = [...startAllThenAdopt(event), { type: SwapperEffect.REPORT_STARTED }];
      break;
    default:
      break;
  }

  return {
    state,
    effects
  };
}

export { SwapperEffect };
export { SwapperEvent };
