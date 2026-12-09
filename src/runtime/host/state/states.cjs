// @ts-check
// The state machines of the host, as tables: what an entrypoint's generation goes through, what the swapper knows of each
// entrypoint and of each edit. A move the table does not list is refused, never made
"use strict";
const { fail, ok, Reason } = require("./result.cjs");

/** A generation's life. */
const GenerationPhase = Object.freeze({
  STARTING: "starting",
  RUNNING: "running",
  STOPPING: "stopping",
  RETIRED: "retired"
});
/** What the swapper knows of an entrypoint. Absent means it was never started or was removed. */
const EntryStatus = Object.freeze({
  RUNNING: "running",
  FAILED: "failed",
  STALE: "stale",
  LOADING: "loading"
});
/** What the swapper knows of an edit: taken in, or applied and failed, so that the next edit retries it. */
const EditStatus = Object.freeze({
  PENDING: "pending",
  FAILED: "failed"
});

/** @typedef {typeof GenerationPhase[keyof typeof GenerationPhase]} Phase */
/** @typedef {typeof EntryStatus[keyof typeof EntryStatus]} Status */
/** @typedef {typeof EditStatus[keyof typeof EditStatus]} EditState */

/** @type {Record<Phase, Phase[]>} */
const GENERATION_MOVES = {
  [GenerationPhase.STARTING]: [GenerationPhase.RUNNING, GenerationPhase.STOPPING],
  [GenerationPhase.RUNNING]: [GenerationPhase.STOPPING],
  [GenerationPhase.STOPPING]: [GenerationPhase.RETIRED],
  [GenerationPhase.RETIRED]: []
};
/** @type {Record<Status, Status[]>} */
const ENTRY_MOVES = {
  [EntryStatus.RUNNING]: [EntryStatus.STALE, EntryStatus.LOADING],
  [EntryStatus.STALE]: [EntryStatus.LOADING],
  [EntryStatus.LOADING]: [EntryStatus.RUNNING, EntryStatus.FAILED],
  [EntryStatus.FAILED]: [EntryStatus.STALE, EntryStatus.LOADING]
};
/** @type {Record<EditState, EditState[]>} */
const EDIT_MOVES = {
  [EditStatus.PENDING]: [EditStatus.FAILED],
  [EditStatus.FAILED]: [EditStatus.PENDING]
};

/**
 * @template {string} S
 * @param {{ moves: Record<string, S[]>, from: S | undefined, to: S, start: S }} parts
 * @returns {boolean} Whether `from` may move to `to`; with nothing before it, only to `start`.
 */
function isLegalMove({ moves, from, to, start }) {
  if (from === undefined) {
    return to === start;
  }

  return moves[from]?.includes(to) ?? false;
}

/** @param {{ from: Phase | undefined, to: Phase }} parts */
function isLegalPhase({ from, to }) {
  return isLegalMove({
    moves: GENERATION_MOVES,
    from,
    to,
    start: GenerationPhase.STARTING
  });
}

/**
 * Moves a generation along its life; a move the table does not list is refused.
 * @param {{ entry: { phase?: Phase | undefined }, to: Phase }} parts
 */
function advancePhase({ entry, to }) {
  const from = entry.phase;
  const isLegal = isLegalPhase({
    from,
    to
  });
  if (!isLegal) {
    return fail({
      kind: Reason.ILLEGAL_TRANSITION,
      message: `A generation cannot go from ${from ?? "nothing"} to ${to}`
    });
  }

  entry.phase = to;
  return ok(to);
}

/**
 * What the swapper kept before the tables: sets of names and ids.
 * @typedef {object} LegacySwapperState
 * @property {Set<string>} editedIds The edits not applied yet.
 * @property {Set<string>} failedNames What failed to load or activate.
 * @property {Set<string>} failedIds The edits behind those failures.
 * @property {boolean} isReconfigureNeeded Whether the configuration changed with no swapper left to apply it.
 */
/**
 * What the swapper keeps across sessions.
 * @typedef {object} SwapperState
 * @property {Map<string, Status>} entries The entrypoints it has started, by name.
 * @property {Map<string, EditState>} edits The edited module ids it holds: not applied yet, or behind a failure.
 * @property {boolean} isReconfigureNeeded Whether the configuration changed with no swapper left to apply it.
 */

/** @returns {SwapperState} */
function createSwapperState() {
  return {
    entries: new Map(),
    edits: new Map(),
    isReconfigureNeeded: false
  };
}

/**
 * The state a previous version of the runtime handed over, which held `Set`s, brought to this shape in place, so an
 * earlier session's state is taken over by this one without a restart.
 * @param {Partial<SwapperState> & Partial<LegacySwapperState>} state
 * @returns {SwapperState}
 */
function adoptSwapperState(state) {
  const { editedIds, failedNames, failedIds } = state;
  state.entries ??= new Map([...(failedNames ?? [])].map(name => [name, EntryStatus.FAILED]));
  state.edits ??= new Map([
    ...[...(editedIds ?? [])].map(id => /** @type {[string, EditState]} */ ([id, EditStatus.PENDING])),
    ...[...(failedIds ?? [])].map(id => /** @type {[string, EditState]} */ ([id, EditStatus.FAILED]))
  ]);
  state.isReconfigureNeeded ??= false;
  delete state.editedIds;
  delete state.failedNames;
  delete state.failedIds;
  return /** @type {SwapperState} */ (state);
}

/**
 * Moves an entrypoint's status along its table.
 * @param {{ state: SwapperState, name: string, to: Status }} parts
 */
function moveEntry({ state, name, to }) {
  const from = state.entries.get(name);
  if (
    !isLegalMove({
      moves: ENTRY_MOVES,
      from,
      to,
      start: EntryStatus.LOADING
    })
  ) {
    return fail({
      kind: Reason.ILLEGAL_TRANSITION,
      message: `${name} cannot go from ${from ?? "absent"} to ${to}`
    });
  }

  state.entries.set(name, to);
  return ok(to);
}

/**
 * Takes an edit in or marks it failed, along the edit table.
 * @param {{ state: SwapperState, id: string, to: EditState }} parts
 */
function moveEdit({ state, id, to }) {
  const from = state.edits.get(id);
  if (from === undefined ? to !== EditStatus.PENDING : !EDIT_MOVES[from].includes(to)) {
    return fail({
      kind: Reason.ILLEGAL_TRANSITION,
      message: `The edit ${id} cannot go from ${from ?? "absent"} to ${to}`
    });
  }

  state.edits.set(id, to);
  return ok(to);
}

/**
 * @param {{ map: Map<string, string>, status: string }} parts
 * @returns {string[]} The keys at `status`.
 */
function keysAt({ map, status }) {
  return [...map].filter(([, value]) => value === status).map(([key]) => key);
}

/** @param {SwapperState} state */
function failedNames(state) {
  return keysAt({
    map: state.entries,
    status: EntryStatus.FAILED
  });
}

/** @param {SwapperState} state */
function failedEdits(state) {
  return keysAt({
    map: state.edits,
    status: EditStatus.FAILED
  });
}

module.exports = {
  GenerationPhase,
  EntryStatus,
  EditStatus,
  GENERATION_MOVES,
  ENTRY_MOVES,
  EDIT_MOVES,
  isLegalPhase,
  advancePhase,
  createSwapperState,
  adoptSwapperState,
  moveEntry,
  moveEdit,
  failedNames,
  failedEdits
};
