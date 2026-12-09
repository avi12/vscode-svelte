// @ts-check
// What a change asks of the host, decided without doing any of it: the swapper and the session execute the plan. The
// same plan is what the log reports
"use strict";
const { staleUnits } = require("./units.cjs");

/** What a plan asks for. */
const PlanKind = Object.freeze({
  /** The running generations stay; what the plan lists is replaced in place. */
  SWAP: "swap",
  /** The host modules start anew, on a new runner or on the whole runtime. */
  RESTART_HOST: "restart-host",
  /** Only a window reload applies it. */
  PENDING_RELOAD: "pending-reload"
});
/** How far a restart reaches. */
const RestartScope = Object.freeze({
  /** What the entrypoints hold the code of changed, so they all start anew along with the session. */
  EVERYTHING: "everything",
  /** The entrypoints run on a new module runner. */
  RUNNER: "runner"
});
/** Why the host modules start anew. */
const RestartReason = Object.freeze({
  HELD_BY_ENTRYPOINTS: "held-by-entrypoints",
  RUNNER_CHANGED: "runner-changed",
  REQUESTED: "requested",
  OPTIONS_CHANGED: "options-changed"
});
/** The one runtime module no session replaces. */
const LOADER = "loader.cjs";

/**
 * What a change asks of the entrypoints: `Swap`, or `Restart(reason)`.
 * @typedef {{ kind: "swap" } | { kind: "restart", reason: string }} RestartRequest
 */

/** The change that leaves the running host modules be. @type {RestartRequest} */
const SWAP = Object.freeze({ kind: "swap" });

/**
 * @param {string} reason One of `RestartReason`.
 * @returns {RestartRequest}
 */
function restart(reason) {
  return {
    kind: "restart",
    reason
  };
}

/**
 * The request in whichever form a signal gave it: the enum, or the boolean an earlier version of the runtime sends.
 * @param {{ restart?: RestartRequest | undefined, isRestartNeeded?: boolean | undefined } | boolean | undefined} change
 * @returns {RestartRequest}
 */
function restartOf(change) {
  if (typeof change === "boolean") {
    return change ? restart(RestartReason.REQUESTED) : SWAP;
  }

  if (change?.restart?.kind === "restart") {
    return change.restart;
  }

  return change?.isRestartNeeded ? restart(RestartReason.REQUESTED) : SWAP;
}

/**
 * @param {RestartRequest} request
 * @returns {boolean}
 */
function isRestart(request) {
  return request.kind === "restart";
}

/**
 * Both asks in one: a restart stays one, with the first reason.
 * @param {{ first: RestartRequest, second: RestartRequest }} parts
 * @returns {RestartRequest}
 */
function mergeRestarts({ first, second }) {
  return isRestart(first) ? first : second;
}

/**
 * What the swapper knows when edits arrive.
 * @typedef {object} EditState
 * @property {{ name: string, file: string }[]} discovered The entrypoints on disk now.
 * @property {Map<string, string>} running The file each running entrypoint runs.
 * @property {string[]} failed The entrypoints that failed to start, retried with the next edit.
 * @property {string[]} failedEdits The edits behind those failures.
 * @property {string[]} staleFiles The files of the modules the edits made stale.
 */
/**
 * What the session knows when a change of the runtime's modules arrives.
 * @typedef {object} RuntimeChange
 * @property {string[]} modules The changed ones, from the runtime's folder.
 * @property {RestartRequest} restart What the signal asked.
 */
/**
 * @typedef {object} SwapPlan
 * @property {"swap"} kind Which plan it is.
 * @property {string[]} stop Entrypoints no longer on disk.
 * @property {{ name: string, file: string }[]} start Entrypoints to run a new generation of.
 * @property {string[]} invalidate Edited module ids whose instances, and their importers', go stale.
 * @property {boolean} isNoop Nothing to do at all.
 * @property {boolean} closesRelay Whether the relay is replaced under the running entrypoints.
 */
/**
 * @typedef {object} RestartPlan
 * @property {"restart-host"} kind Which plan it is.
 * @property {string} scope One of `RestartScope`.
 * @property {RestartRequest} restart Why.
 * @property {boolean} closesRelay Whether the relay is replaced under the running entrypoints.
 */
/**
 * @typedef {object} ReloadPlan
 * @property {"pending-reload"} kind Which plan it is.
 * @property {string} reason What waits for the reload.
 */
/** @typedef {SwapPlan | RestartPlan | ReloadPlan} Plan */

/**
 * @param {{ state: EditState, ids: string[] }} parts
 * @returns {SwapPlan}
 */
function planEdits({ state, ids }) {
  const { discovered, running, failed, failedEdits, staleFiles } = state;
  const stop = [...running.keys()].filter(name => !discovered.some(entrypoint => entrypoint.name === name));
  // A failed one is retried with an edit, not just because another file came or went
  const start = discovered.filter(({ name, file }) =>
    failed.includes(name) ? ids.length > 0 : staleFiles.includes(file) || running.get(name) !== file
  );
  return {
    kind: PlanKind.SWAP,
    stop,
    start,
    invalidate: [...new Set([...ids, ...failedEdits])],
    isNoop: staleFiles.length === 0 && stop.length === 0 && start.length === 0,
    closesRelay: false
  };
}

/** @param {RuntimeChange} change @returns {Plan} */
function planRuntime({ modules, restart: request }) {
  const changed = modules.filter(name => name !== LOADER);
  const isLoaderOnly = modules.length > 0 && changed.length === 0;
  const isRestartAsked = isRestart(request);
  if (isLoaderOnly && !isRestartAsked) {
    return {
      kind: PlanKind.PENDING_RELOAD,
      reason: `${LOADER} only applies with a window reload`
    };
  }

  const units = staleUnits(changed);
  if (units.isEverything) {
    return {
      kind: PlanKind.RESTART_HOST,
      scope: RestartScope.EVERYTHING,
      restart: restart(RestartReason.HELD_BY_ENTRYPOINTS),
      closesRelay: units.isRelay
    };
  }

  const isRunnerRestarted = isRestartAsked || units.isRunner;
  if (isRunnerRestarted) {
    return {
      kind: PlanKind.RESTART_HOST,
      scope: RestartScope.RUNNER,
      restart: isRestartAsked ? request : restart(RestartReason.RUNNER_CHANGED),
      closesRelay: units.isRelay
    };
  }

  return {
    kind: PlanKind.SWAP,
    stop: [],
    start: [],
    invalidate: [],
    isNoop: !units.isRelay,
    closesRelay: units.isRelay
  };
}

/**
 * Decides what a change asks of the host.
 * @param {{ state?: EditState, changes: { ids: string[] } | RuntimeChange }} parts Edits of the host modules, or a
 *   change of the runtime's own.
 * @returns {Plan}
 */
function planSwap({ state, changes }) {
  if ("modules" in changes) {
    return planRuntime(changes);
  }

  if (state === undefined) {
    throw new TypeError("Planning edits needs the state of the swapper");
  }

  return planEdits({
    state,
    ids: changes.ids
  });
}

module.exports = {
  PlanKind,
  RestartScope,
  RestartReason,
  SWAP,
  restart,
  restartOf,
  isRestart,
  mergeRestarts,
  planSwap
};
