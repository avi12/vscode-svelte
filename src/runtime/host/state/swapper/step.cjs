// @ts-check
// The pure core of the swapper: `step({ state, event })` answers the next state and the effects to run, as data.
// `ENTRY_MOVES` and `EDIT_MOVES` in `states.cjs` stay the one list of legal moves; a move they refuse becomes a `Log`
// effect, as the swapper always logged it and went on. `planSwap` decides what a batch does; `step` carries it out
"use strict";
const { PlanKind } = require("../../changes/plan.cjs");
const { SwapperEffect, SwapperEvent } = require("./names.cjs");
const { EditStatus, EntryStatus, ENTRY_MOVES, EDIT_MOVES } = require("../states.cjs");

/** @typedef {import("./names.cjs").SwapperEffectData} SwapperEffectData */
/** @typedef {import("./names.cjs").SwapperStepState} SwapperStepState */
/** @typedef {import("./names.cjs").SwapperEventData} SwapperEventData */
/** @typedef {{ state: SwapperStepState, effects: SwapperEffectData[] }} Stepped */

/** @param {SwapperStepState} state */
function copy(state) {
  return {
    ...state,
    entries: new Map(state.entries),
    edits: new Map(state.edits)
  };
}

/**
 * Moves an entrypoint's status along its table, in the copy; a refused move is a log line and leaves it be.
 * @param {{ state: SwapperStepState, name: string, to: import("../states.cjs").Status }} parts
 * @returns {SwapperEffectData[]} The log of a refusal, else nothing
 */
function moveEntry({ state, name, to }) {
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

/**
 * @param {{ state: SwapperStepState, id: string, to: import("../states.cjs").EditState }} parts
 * @returns {SwapperEffectData[]}
 */
function moveEdit({ state, id, to }) {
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

/**
 * @param {{ map: Map<string, string>, status: string }} parts
 * @returns {string[]} The keys at `status`
 */
function keysAt({ map, status }) {
  return [...map].filter(([, value]) => value === status).map(([key]) => key);
}

/**
 * @param {{ state: SwapperStepState, names: string[] }} parts
 * @returns {SwapperEffectData[]}
 */
function markStale({ state, names }) {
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

/** @param {string} name */
function stopEffects(name) {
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

/**
 * @param {{ state: SwapperStepState, event: SwapperEventData }} parts
 * @returns {SwapperEffectData[]}
 */
function planned({ state, event }) {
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

/**
 * @param {{ state: SwapperStepState, event: SwapperEventData }} parts
 * @returns {SwapperEffectData[]}
 */
function settled({ state, event }) {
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

/**
 * @param {{ state: SwapperStepState, event: SwapperEventData }} parts
 * @returns {SwapperEffectData[]}
 */
function retry({ state, event }) {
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

/**
 * @param {{ state: SwapperStepState, event: SwapperEventData }} parts
 * @returns {SwapperEffectData[]}
 */
function reconfigure({ state, event }) {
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

/**
 * @param {{ state: SwapperStepState, event: SwapperEventData }} parts
 * @returns {SwapperEffectData[]}
 */
function edit({ state, event }) {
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

/** @param {SwapperEventData} event */
function startAllThenAdopt(event) {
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
 * @param {{ state: SwapperStepState, event: SwapperEventData }} parts
 * @returns {Stepped}
 */
function step({ state: current, event }) {
  const state = copy(current);
  const { name = "" } = event;
  /** @type {SwapperEffectData[]} */
  let effects = [];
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

module.exports = {
  SwapperEffect,
  SwapperEvent,
  step
};
