// What a change asks of the host, decided without doing any of it: the swapper and the session execute the plan. The
// same plan is what the log reports

import { lazyGuard } from "#runtime/shared/zod/guard.ts";

import { staleUnits } from "./units.ts";

/** What a plan asks for. */
export const PlanKind = Object.freeze({
  /** The running generations stay; what the plan lists is replaced in place. */
  SWAP: "swap",
  /** The host modules start anew, on a new runner or on the whole runtime. */
  RESTART_HOST: "restart-host",
  /** Only a window reload applies it. */
  PENDING_RELOAD: "pending-reload"
} as const);
/** How far a restart reaches. */
export const RestartScope = Object.freeze({
  /** What the entrypoints hold the code of changed, so they all start anew along with the session. */
  EVERYTHING: "everything",
  /** The entrypoints run on a new module runner. */
  RUNNER: "runner"
});
/** Why the host modules start anew. */
export const RestartReason = Object.freeze({
  HELD_BY_ENTRYPOINTS: "held-by-entrypoints",
  RUNNER_CHANGED: "runner-changed",
  REQUESTED: "requested",
  OPTIONS_CHANGED: "options-changed"
});
/** The one runtime module no session replaces. */
const LOADER = "loader.cjs";

/** What a change asks of the entrypoints: `Swap`, or `Restart(reason)`. */
export type RestartRequest =
  | { kind: "swap" }
  | {
      kind: "restart";
      reason: string;
    };

/** The change that leaves the running host modules be. */
export const SWAP: RestartRequest = Object.freeze({ kind: "swap" });

/**
 * A request to start the host modules anew.
 * @param reason - One of `RestartReason`.
 */
export function restart(reason: string) {
  const request: RestartRequest = {
    kind: "restart",
    reason
  };
  return request;
}

/**
 * The request in whichever form a signal gave it: the enum, or the boolean an earlier version of the runtime sends.
 */
export function restartOf(
  change:
    | {
        restart?: RestartRequest | undefined;
        isRestartNeeded?: boolean | undefined;
      }
    | boolean
    | undefined
) {
  if (typeof change === "boolean") {
    return change ? restart(RestartReason.REQUESTED) : SWAP;
  }

  if (change?.restart?.kind === "restart") {
    return change.restart;
  }

  return change?.isRestartNeeded ? restart(RestartReason.REQUESTED) : SWAP;
}

/** Whether the request asks for a restart. */
export function isRestart(request: RestartRequest) {
  return request.kind === "restart";
}

/** Both asks in one: a restart stays one, with the first reason. */
export function mergeRestarts({ first, second }: { first: RestartRequest; second: RestartRequest }) {
  return isRestart(first) ? first : second;
}

/** What the swapper knows when edits arrive. */
export interface EditState {
  /** The entrypoints on disk now. */
  discovered: {
    name: string;
    file: string;
  }[];
  /** The file each running entrypoint runs. */
  running: Map<string, string>;
  /** The entrypoints that failed to start, retried with the next edit. */
  failed: string[];
  /** The edits behind those failures. */
  failedEdits: string[];
  /** The files of the modules the edits made stale. */
  staleFiles: string[];
}
/** What the session knows when a change of the runtime's modules arrives. */
export interface RuntimeChange {
  /** The changed ones, from the runtime's folder. */
  modules: string[];
  /** What the signal asked. */
  restart: RestartRequest;
}
interface SwapPlan {
  /** Which plan it is. */
  kind: typeof PlanKind.SWAP;
  /** Entrypoints no longer on disk. */
  stop: string[];
  /** Entrypoints to run a new generation of. */
  start: {
    name: string;
    file: string;
  }[];
  /** Edited module ids whose instances, and their importers', go stale. */
  invalidate: string[];
  /** Nothing to do at all. */
  isNoop: boolean;
  /** Whether the relay is replaced under the running entrypoints. */
  closesRelay: boolean;
}
interface RestartPlan {
  /** Which plan it is. */
  kind: typeof PlanKind.RESTART_HOST;
  /** One of `RestartScope`. */
  scope: string;
  /** Why. */
  restart: RestartRequest;
  /** Whether the relay is replaced under the running entrypoints. */
  closesRelay: boolean;
}
interface ReloadPlan {
  /** Which plan it is. */
  kind: typeof PlanKind.PENDING_RELOAD;
  /** What waits for the reload. */
  reason: string;
}
type Plan = SwapPlan | RestartPlan | ReloadPlan;

function planEdits({ state, ids }: { state: EditState; ids: string[] }) {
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

function planRuntime({ modules, restart: request }: RuntimeChange) {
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
 * @param parts - Edits of the host modules, or a
 * change of the runtime's own.
 */
export function planSwap({ state, changes }: { state?: EditState; changes: { ids: string[] } | RuntimeChange }) {
  const plan: Plan = planOf({
    changes,
    ...(state && {
      state
    })
  });
  return plan;
}

function planOf({ state, changes }: { state?: EditState; changes: { ids: string[] } | RuntimeChange }) {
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

/** What a step answered with, checked to be a plan. */
export const isPlan = lazyGuard(z => {
  const shape = z.union([
    z.looseObject({
      kind: z.literal(PlanKind.SWAP),
      stop: z.array(z.string()),
      start: z.array(
        z.looseObject({
          name: z.string(),
          file: z.string()
        })
      ),
      invalidate: z.array(z.string()),
      isNoop: z.boolean(),
      closesRelay: z.boolean()
    }),
    z.looseObject({
      kind: z.literal(PlanKind.RESTART_HOST),
      scope: z.string(),
      restart: z.looseObject({}),
      closesRelay: z.boolean()
    }),
    z.looseObject({
      kind: z.literal(PlanKind.PENDING_RELOAD),
      reason: z.string()
    })
  ]);
  return z.custom<ReturnType<typeof planSwap>>(value => shape.safeParse(value).success);
});
