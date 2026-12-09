// The names the swapper's step speaks in: what happened to it, what it asks for, and the shapes of both

/** What happened to the swapper. */
import type { EditState, Status } from "#runtime/host/state/states.ts";

export const SwapperEvent = Object.freeze({
  EDIT: "edit",
  FLUSH: "flush",
  PLANNED: "planned",
  STALE: "stale",
  START: "start",
  LOADED: "loaded",
  LOAD_FAILED: "load-failed",
  SETTLED: "settled",
  STOP: "stop",
  RETRY: "retry",
  RECONFIGURE: "reconfigure",
  RUNNER_REPLACED: "runner-replaced",
  BOOT: "boot"
});

/** What the shell is asked to do; each is plain data, run in the order listed. */
export const SwapperEffect = Object.freeze({
  PLAN: "plan",
  INVALIDATE: "invalidate",
  STOP_ENTRY: "stop-entry",
  START_ALL: "start-all",
  IMPORT_ENTRY: "import-entry",
  ADOPT_VIEWS: "adopt-views",
  REPORT_SWAP: "report-swap",
  REPORT_STARTED: "report-started",
  REPORT_RECONFIGURED: "report-reconfigured",
  REPLACE_RUNNER: "replace-runner",
  LOG: "log"
});

/** An effect the swapper asks for, as data. */
export interface SwapperEffectData {
  /** What to do (`SwapperEffect`). */
  type: string;
  /** The entrypoint it is about. */
  name?: string;
  /** Entrypoints to start, in order. */
  names?: string[];
  /** Edited module ids. */
  ids?: string[];
  /** What to log. */
  message?: string;
  /** What to log if it throws. */
  onError?: string;
}
/** What the swapper's machine holds. */
export interface SwapperStepState {
  /** What it knows of each entrypoint. */
  entries: Map<string, Status>;
  /** What it holds of each edit. */
  edits: Map<string, EditState>;
  /** Whether a configuration change waits for a swapper. */
  isReconfigureNeeded: boolean;
}
/** An event of the swapper, as data. */
export interface SwapperEventData {
  /** What happened (`SwapperEvent`). */
  type: string;
  /** For `edit` and `settled`: the edited module ids. */
  ids?: string[];
  /** For `start`, `loaded`, `load-failed` and `stop`. */
  name?: string;
  /** For `stale`: the entrypoints about to start anew. */
  names?: string[];
  /** For `retry`: the entrypoints whose registrations are to be made anew. */
  owners?: string[];
  /** For `retry`, `runner-replaced` and `boot`: the entrypoint names on disk, in order. */
  discovered?: string[];
  /** For `planned`. */
  plan?: {
    kind: string;
    isNoop?: boolean;
    invalidate?: string[];
    stop?: string[];
    start?: { name: string }[];
  };
  /** For `settled`: every entrypoint of the batch runs its latest version. */
  isStarted?: boolean;
  /** For `settled`: the batch re-evaluated modules. */
  hasStale?: boolean;
  /** For `reconfigure`: the swapper takes no more work. */
  isClosed?: boolean;
}
