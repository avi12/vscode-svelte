// The state machines of the host, as tables: what an entrypoint's generation goes through, what the swapper knows of each
// entrypoint and of each edit. A move the table does not list is refused, never made

import { fail, ok, Reason } from "./result.ts";

/** A generation's life. */
export const GenerationPhase = Object.freeze({
  STARTING: "starting",
  RUNNING: "running",
  STOPPING: "stopping",
  RETIRED: "retired"
});
/** What the swapper knows of an entrypoint. Absent means it was never started or was removed. */
export const EntryStatus = Object.freeze({
  RUNNING: "running",
  FAILED: "failed",
  STALE: "stale",
  LOADING: "loading"
});
/** What the swapper knows of an edit: taken in, or applied and failed, so that the next edit retries it. */
export const EditStatus = Object.freeze({
  PENDING: "pending",
  FAILED: "failed"
});

/**
 *
 */
export type Phase = (typeof GenerationPhase)[keyof typeof GenerationPhase];
/**
 *
 */
export type Status = (typeof EntryStatus)[keyof typeof EntryStatus];
/**
 *
 */
export type EditState = (typeof EditStatus)[keyof typeof EditStatus];

export const GENERATION_MOVES: Record<Phase, Phase[]> = {
  [GenerationPhase.STARTING]: [GenerationPhase.RUNNING, GenerationPhase.STOPPING],
  [GenerationPhase.RUNNING]: [GenerationPhase.STOPPING],
  [GenerationPhase.STOPPING]: [GenerationPhase.RETIRED],
  [GenerationPhase.RETIRED]: []
};

export const ENTRY_MOVES: Record<Status, Status[]> = {
  [EntryStatus.RUNNING]: [EntryStatus.STALE, EntryStatus.LOADING],
  [EntryStatus.STALE]: [EntryStatus.LOADING],
  [EntryStatus.LOADING]: [EntryStatus.RUNNING, EntryStatus.FAILED],
  [EntryStatus.FAILED]: [EntryStatus.STALE, EntryStatus.LOADING]
};

export const EDIT_MOVES: Record<EditState, EditState[]> = {
  [EditStatus.PENDING]: [EditStatus.FAILED],
  [EditStatus.FAILED]: [EditStatus.PENDING]
};

/** @returns Whether `from` may move to `to`; with nothing before it, only to `start`. */
function isLegalMove<S extends string>({
  moves,
  from,
  to,
  start
}: {
  moves: Record<string, S[]>;
  from: S | undefined;
  to: S;
  start: S;
}): boolean {
  if (from === undefined) {
    return to === start;
  }

  return moves[from]?.includes(to) ?? false;
}

/**
 *
 */
export function isLegalPhase({ from, to }: { from: Phase | undefined; to: Phase }) {
  return isLegalMove({
    moves: GENERATION_MOVES,
    from,
    to,
    start: GenerationPhase.STARTING
  });
}

/** Moves a generation along its life; a move the table does not list is refused. */
export function advancePhase({ entry, to }: { entry: { phase?: Phase | undefined }; to: Phase }) {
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

/** What the swapper kept before the tables: sets of names and ids. */
export interface LegacySwapperState {
  /** The edits not applied yet. */
  editedIds: Set<string>;
  /** What failed to load or activate. */
  failedNames: Set<string>;
  /** The edits behind those failures. */
  failedIds: Set<string>;
  /** Whether the configuration changed with no swapper left to apply it. */
  isReconfigureNeeded: boolean;
}
/** What the swapper keeps across sessions. */
export interface SwapperState {
  /** The entrypoints it has started, by name. */
  entries: Map<string, Status>;
  /** The edited module ids it holds: not applied yet, or behind a failure. */
  edits: Map<string, EditState>;
  /** Whether the configuration changed with no swapper left to apply it. */
  isReconfigureNeeded: boolean;
}

/**
 *
 */
export function createSwapperState(): SwapperState {
  return {
    entries: new Map(),
    edits: new Map(),
    isReconfigureNeeded: false
  };
}

/**
 * The state a previous version of the runtime handed over, which held `Set`s, brought to this shape in place, so an
 * earlier session's state is taken over by this one without a restart.
 */
export function adoptSwapperState(state: Partial<SwapperState> & Partial<LegacySwapperState>): SwapperState {
  const { editedIds, failedNames, failedIds } = state;
  state.entries ??= new Map([...(failedNames ?? [])].map(name => [name, EntryStatus.FAILED]));
  state.edits ??= new Map([
    ...[...(editedIds ?? [])].map(id => [id, EditStatus.PENDING] as [string, EditState]),
    ...[...(failedIds ?? [])].map(id => [id, EditStatus.FAILED] as [string, EditState])
  ]);
  state.isReconfigureNeeded ??= false;
  delete state.editedIds;
  delete state.failedNames;
  delete state.failedIds;
  return state as SwapperState;
}

/** Moves an entrypoint's status along its table. */
export function moveEntry({ state, name, to }: { state: SwapperState; name: string; to: Status }) {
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

/** Takes an edit in or marks it failed, along the edit table. */
export function moveEdit({ state, id, to }: { state: SwapperState; id: string; to: EditState }) {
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

/** @returns The keys at `status`. */
function keysAt({ map, status }: { map: Map<string, string>; status: string }): string[] {
  return [...map].filter(([, value]) => value === status).map(([key]) => key);
}

/**
 *
 */
export function failedNames(state: SwapperState) {
  return keysAt({
    map: state.entries,
    status: EntryStatus.FAILED
  });
}

/**
 *
 */
export function failedEdits(state: SwapperState) {
  return keysAt({
    map: state.edits,
    status: EditStatus.FAILED
  });
}
