// @ts-check
// The names the swapper's step speaks in: what happened to it, what it asks for, and the shapes of both
"use strict";

/** What happened to the swapper. */
const SwapperEvent = Object.freeze({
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
const SwapperEffect = Object.freeze({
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

/**
 * @typedef {object} SwapperEffectData
 * @property {string} type What to do (`SwapperEffect`).
 * @property {string} [name] The entrypoint it is about.
 * @property {string[]} [names] Entrypoints to start, in order.
 * @property {string[]} [ids] Edited module ids.
 * @property {string} [message] What to log.
 * @property {string} [onError] What to log if it throws.
 */
/**
 * @typedef {object} SwapperStepState
 * @property {Map<string, import("../states.cjs").Status>} entries What it knows of each entrypoint.
 * @property {Map<string, import("../states.cjs").EditState>} edits What it holds of each edit.
 * @property {boolean} isReconfigureNeeded Whether a configuration change waits for a swapper.
 */
/**
 * @typedef {object} SwapperEventData
 * @property {string} type What happened (`SwapperEvent`).
 * @property {string[]} [ids] For `edit` and `settled`: the edited module ids.
 * @property {string} [name] For `start`, `loaded`, `load-failed` and `stop`.
 * @property {string[]} [names] For `stale`: the entrypoints about to start anew.
 * @property {string[]} [owners] For `retry`: the entrypoints whose registrations are to be made anew.
 * @property {string[]} [discovered] For `retry`, `runner-replaced` and `boot`: the entrypoint names on disk, in order.
 * @property {{ kind: string, isNoop?: boolean, invalidate?: string[], stop?: string[], start?: { name: string }[] }} [plan] For `planned`.
 * @property {boolean} [isStarted] For `settled`: every entrypoint of the batch runs its latest version.
 * @property {boolean} [hasStale] For `settled`: the batch re-evaluated modules.
 * @property {boolean} [isClosed] For `reconfigure`: the swapper takes no more work.
 */
module.exports = {
  SwapperEffect,
  SwapperEvent
};
