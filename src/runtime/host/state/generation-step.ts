// The pure core of a generation's life: `step({ state, event })` answers the next state and the effects to run, as data.
// `GENERATION_MOVES` in `states.cjs` stays the one list of legal moves; a move it refuses becomes a `Refuse` effect

import { mustDefer, OperationEffect, OperationEvent, stepOperation } from "./operation-step.ts";
import { Reason } from "./result.ts";
import { GenerationPhase, isLegalPhase } from "./states.ts";

/** What happened to a generation. */
export const GenerationEvent = Object.freeze({
  START: "start",
  ACTIVATED: "activated",
  ACTIVATE_FAILED: "activate-failed",
  STOP: "stop",
  TORN_DOWN: "torn-down",
  ...OperationEvent
});

/** What the shell is asked to do; each is plain data, run in the order listed. */
export const Effect = Object.freeze({
  DEACTIVATE: "deactivate",
  DISPOSE_SUBSCRIPTIONS: "dispose-subscriptions",
  DISPOSE_REGISTRATIONS: "dispose-registrations",
  RELEASE_HANDLES: "release-handles",
  LOG: "log",
  RETIRE_CLOCK: "retire-clock",
  PUBLISH: "publish",
  REPORT_MANIFEST: "report-manifest",
  REFUSE: "refuse",
  BEGIN_SWAP: "begin-swap",
  STOP_ENTRY: "stop-entry",
  ACTIVATE_NEXT: "activate-next",
  ACTIVATE_PREVIOUS: "activate-previous",
  OPERATION_OPEN: OperationEffect.OPERATION_OPEN,
  OPERATION_CLOSE: OperationEffect.OPERATION_CLOSE,
  DEFER_DEACTIVATE: OperationEffect.DEFER_DEACTIVATE
});

/** Which clock generation an effect means: the one the caller asked for, or a fresh one. */
export const ClockGeneration = Object.freeze({
  REQUESTED: "requested",
  FRESH: "fresh"
});

type EffectType = (typeof Effect)[keyof typeof Effect];
/**
 *
 */
export interface EffectData {
  /** What to do. */
  type: EffectType;
  /** The entrypoint it is about. */
  name?: string;
  /** A generation, or which clock generation (`ClockGeneration`). */
  generation?: number | string;
  /** What to log. */
  message?: string;
  /** What to log if it throws. */
  onError?: string;
  /** For a refusal: its `Reason`. */
  reason?: string;
  /** For a refusal: the phase it was in. */
  from?: string | undefined;
  /** For a refusal: what it was asked to move to. */
  to?: string | undefined;
  /** For an operation effect: which one. */
  operation?: import("./operation-step.ts").OperationInfo;
  /** For `RELEASE_HANDLES`: leave the handles an operation owns. */
  isKeepingOperations?: boolean;
}
/**
 *
 */
export type GenerationState = {
  name: string;
  generation: number;
  phase: import("./states.ts").Phase | undefined;
} & import("./operation-step.ts").OperationState;
/**
 *
 */
export interface GenerationEventData {
  /** One of `GenerationEvent`. */
  type: string;
  /** What to log. */
  message?: string;
  /** A stop that keeps nothing alive: the extension is shutting down. */
  isForced?: boolean;
  /** For `OPERATION_OPEN`. */
  operation?: import("./operation-step.ts").OperationInfo;
  /** For `OPERATION_SETTLED` and `OPERATION_EXPIRED`. */
  operationId?: string;
  /** For `OPERATION_EXPIRED`: the bound it ran past. */
  minutes?: number;
}

/**
 * @returns What stopping undoes, in order; every one runs even when an earlier one threw. With operations
 * open, registrations are disposed now but `deactivate` and the operations' handles wait for the last to settle
 */
function teardown({ state, isForced }: { state: GenerationState; isForced?: boolean | undefined }): EffectData[] {
  const { name, generation } = state;
  const isDeferred = mustDefer({
    state,
    isForced
  });
  return [
    ...(isDeferred
      ? []
      : [
          {
            type: Effect.DEACTIVATE,
            name,
            onError: `deactivate() of ${name} threw; cleaning up anyway`
          }
        ]),
    {
      type: Effect.DISPOSE_SUBSCRIPTIONS,
      name
    },
    {
      type: Effect.DISPOSE_REGISTRATIONS,
      name
    },
    {
      type: Effect.RELEASE_HANDLES,
      name,
      generation,
      ...(isDeferred ? { isKeepingOperations: true } : {})
    }
  ];
}

/**
 * @param step - A move to `STOPPING`
 * @returns The step, marked as owing `deactivate` when it was deferred
 */
function markDeferred({
  state,
  effects,
  isForced
}: {
  state: GenerationState;
  effects: EffectData[];
  isForced?: boolean | undefined;
}): {
  state: GenerationState;
  effects: EffectData[];
} {
  const isStop = effects.some(({ type }) => type === Effect.DISPOSE_REGISTRATIONS);
  const isDeferred = mustDefer({
    state,
    isForced
  });
  if (!isStop || !isDeferred) {
    return {
      state,
      effects
    };
  }

  return {
    state: {
      ...state,
      isDeactivateDeferred: true
    },
    effects
  };
}

/** @param parts - `effects` run if the move is legal */
function move({
  state,
  to,
  effects
}: {
  state: GenerationState;
  to: import("./states.ts").Phase;
  effects: EffectData[];
}): {
  state: GenerationState;
  effects: EffectData[];
} {
  if (
    !isLegalPhase({
      from: state.phase,
      to
    })
  ) {
    const isAbsent = state.phase === undefined;
    const isStopOfNothing = isAbsent && to === GenerationPhase.STOPPING;
    return {
      state,
      effects: [
        {
          type: Effect.REFUSE,
          reason: isStopOfNothing ? Reason.NOT_RUNNING : Reason.ILLEGAL_TRANSITION,
          from: state.phase,
          to
        }
      ]
    };
  }

  return {
    state: {
      ...state,
      phase: to
    },
    effects
  };
}

/**
 *
 */
export function step({ state, event }: { state: GenerationState; event: GenerationEventData }): {
  state: GenerationState;
  effects: EffectData[];
} {
  switch (event.type) {
    case GenerationEvent.START:
      return move({
        state,
        to: GenerationPhase.STARTING,
        effects: []
      });
    case GenerationEvent.ACTIVATED:
      return move({
        state,
        to: GenerationPhase.RUNNING,
        effects: [{ type: Effect.PUBLISH }, { type: Effect.REPORT_MANIFEST }]
      });
    case GenerationEvent.ACTIVATE_FAILED:
      return markDeferred({
        ...move({
          state,
          to: GenerationPhase.STOPPING,
          effects: [
            {
              type: Effect.LOG,
              message: event.message ?? ""
            },
            {
              type: Effect.RETIRE_CLOCK,
              name: state.name,
              generation: ClockGeneration.FRESH
            },
            ...teardown({ state })
          ]
        })
      });
    case GenerationEvent.STOP:
      return markDeferred({
        ...move({
          state,
          to: GenerationPhase.STOPPING,
          effects: teardown({
            state,
            isForced: event.isForced
          })
        }),
        isForced: event.isForced
      });
    case GenerationEvent.OPERATION_OPEN:
    case GenerationEvent.OPERATION_SETTLED:
    case GenerationEvent.OPERATION_EXPIRED:
      return stepOperation({
        state,
        event
      });
    case GenerationEvent.TORN_DOWN:
      return move({
        state,
        to: GenerationPhase.RETIRED,
        effects: []
      });
    default:
      return {
        state,
        effects: [
          {
            type: Effect.REFUSE,
            reason: Reason.ILLEGAL_TRANSITION,
            from: state.phase,
            to: undefined
          }
        ]
      };
  }
}

/** Where a switch of an entrypoint's code is. */
export const SwitchPhase = Object.freeze({
  IDLE: "idle",
  STOPPING: "stopping",
  ACTIVATING: "activating",
  RESTORING: "restoring",
  DONE: "done"
});

/** What happened in a switch. */
export const SwitchEvent = Object.freeze({
  SWITCH: "switch",
  STOPPED: "stopped",
  ACTIVATED: "activated",
  ACTIVATE_FAILED: "activate-failed",
  RESTORED: "restored"
});

/**
 *
 */
export interface SwitchState {
  /** One of `SwitchPhase`. */
  phase: string;
  /** The entrypoint. */
  name: string;
  /** Whether a generation ran before, which a failure brings back. */
  hasPrevious: boolean;
  /** Once done: whether the next generation runs. */
  isActivated?: boolean;
  /** Once done after a failure: whether the previous one runs again. */
  isRestored?: boolean;
}

/** The switch's legal moves, event by the phases it applies in */
const SWITCH_EVENT_PHASES: Record<string, string[]> = {
  [SwitchEvent.SWITCH]: [SwitchPhase.IDLE],
  [SwitchEvent.STOPPED]: [SwitchPhase.STOPPING],
  [SwitchEvent.ACTIVATED]: [SwitchPhase.ACTIVATING],
  [SwitchEvent.ACTIVATE_FAILED]: [SwitchPhase.ACTIVATING],
  [SwitchEvent.RESTORED]: [SwitchPhase.RESTORING]
};

/**
 * @returns The next step of replacing a generation: stop the previous,
 * activate the next, and bring the previous back when the next fails
 */
export function stepSwitch({
  state,
  event
}: {
  state: SwitchState;
  event: {
    type: string;
    isRestored?: boolean;
  };
}): {
  state: SwitchState;
  effects: EffectData[];
} {
  const { name, hasPrevious } = state;
  if (!SWITCH_EVENT_PHASES[event.type]?.includes(state.phase)) {
    return {
      state,
      effects: [
        {
          type: Effect.REFUSE,
          reason: Reason.ILLEGAL_TRANSITION,
          from: state.phase,
          to: event.type
        }
      ]
    };
  }

  switch (event.type) {
    case SwitchEvent.SWITCH:
      return {
        state: {
          ...state,
          phase: SwitchPhase.STOPPING
        },
        effects: [
          ...(hasPrevious ? [{ type: Effect.BEGIN_SWAP }] : []),
          {
            type: Effect.RETIRE_CLOCK,
            name,
            generation: ClockGeneration.REQUESTED
          },
          {
            type: Effect.STOP_ENTRY,
            name
          }
        ]
      };
    case SwitchEvent.STOPPED:
      return {
        state: {
          ...state,
          phase: SwitchPhase.ACTIVATING
        },
        effects: [
          {
            type: Effect.ACTIVATE_NEXT,
            name
          }
        ]
      };
    case SwitchEvent.ACTIVATED:
      return {
        state: {
          ...state,
          phase: SwitchPhase.DONE,
          isActivated: true
        },
        effects: []
      };
    case SwitchEvent.ACTIVATE_FAILED:
      if (!hasPrevious) {
        return {
          state: {
            ...state,
            phase: SwitchPhase.DONE,
            isActivated: false,
            isRestored: false
          },
          effects: []
        };
      }

      return {
        state: {
          ...state,
          phase: SwitchPhase.RESTORING
        },
        effects: [
          {
            type: Effect.RETIRE_CLOCK,
            name,
            generation: ClockGeneration.FRESH
          },
          {
            type: Effect.ACTIVATE_PREVIOUS,
            name
          }
        ]
      };
    default: {
      const isRestored = event.isRestored === true;
      return {
        state: {
          ...state,
          phase: SwitchPhase.DONE,
          isActivated: false,
          isRestored
        },
        // Nothing runs again: the `exports` are built from what is left
        effects: isRestored ? [] : [{ type: Effect.PUBLISH }]
      };
    }
  }
}
