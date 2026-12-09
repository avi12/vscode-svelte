// @ts-check
// The pure core of a generation's life: `step({ state, event })` answers the next state and the effects to run, as data.
// `GENERATION_MOVES` in `states.cjs` stays the one list of legal moves; a move it refuses becomes a `Refuse` effect
"use strict";
const { Reason } = require("./result.cjs");
const { GenerationPhase, isLegalPhase } = require("./states.cjs");
const { OperationEffect, OperationEvent, mustDefer, stepOperation } = require("./operation-step.cjs");

/** What happened to a generation. */
const GenerationEvent = Object.freeze({
  START: "start",
  ACTIVATED: "activated",
  ACTIVATE_FAILED: "activate-failed",
  STOP: "stop",
  TORN_DOWN: "torn-down",
  ...OperationEvent
});

/** What the shell is asked to do; each is plain data, run in the order listed. */
const Effect = Object.freeze({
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
  OPERATION_ABORT: OperationEffect.OPERATION_ABORT,
  DEFER_DEACTIVATE: OperationEffect.DEFER_DEACTIVATE
});

/** Which clock generation an effect means: the one the caller asked for, or a fresh one. */
const ClockGeneration = Object.freeze({
  REQUESTED: "requested",
  FRESH: "fresh"
});

/** @typedef {typeof Effect[keyof typeof Effect]} EffectType */
/**
 * @typedef {object} EffectData
 * @property {EffectType} type What to do.
 * @property {string} [name] The entrypoint it is about.
 * @property {number | string} [generation] A generation, or which clock generation (`ClockGeneration`).
 * @property {string} [message] What to log.
 * @property {string} [onError] What to log if it throws.
 * @property {string} [reason] For a refusal: its `Reason`.
 * @property {string | undefined} [from] For a refusal: the phase it was in.
 * @property {string | undefined} [to] For a refusal: what it was asked to move to.
 * @property {import("./operation-step.cjs").OperationInfo} [operation] For an operation effect: which one.
 * @property {boolean} [isKeepingOperations] For `RELEASE_HANDLES`: leave the handles an operation owns.
 * @property {number} [minutes] For `OPERATION_ABORT`: the bound it ran past.
 */
/** @typedef {{ name: string, generation: number, phase: import("./states.cjs").Phase | undefined } & import("./operation-step.cjs").OperationState} GenerationState */
/**
 * @typedef {object} GenerationEventData
 * @property {string} type One of `GenerationEvent`.
 * @property {string} [message] What to log.
 * @property {boolean} [isForced] A stop that keeps nothing alive: the extension is shutting down.
 * @property {import("./operation-step.cjs").OperationInfo} [operation] For `OPERATION_OPEN`.
 * @property {string} [operationId] For `OPERATION_SETTLED` and `OPERATION_EXPIRED`.
 * @property {number} [minutes] For `OPERATION_EXPIRED`: the bound it ran past.
 */

/**
 * @param {{ state: GenerationState, isForced?: boolean }} parts
 * @returns {EffectData[]} What stopping undoes, in order; every one runs even when an earlier one threw. With operations
 *   open, registrations are disposed now but `deactivate` and the operations' handles wait for the last to settle
 */
function teardown({ state, isForced }) {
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
 * @param {{ state: GenerationState, effects: EffectData[], isForced?: boolean }} step A move to `STOPPING`
 * @returns {{ state: GenerationState, effects: EffectData[] }} The step, marked as owing `deactivate` when it was deferred
 */
function markDeferred({ state, effects, isForced }) {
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

/**
 * @param {{ state: GenerationState, to: import("./states.cjs").Phase, effects: EffectData[] }} parts `effects` run if the move is legal
 * @returns {{ state: GenerationState, effects: EffectData[] }}
 */
function move({ state, to, effects }) {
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
 * @param {{ state: GenerationState, event: GenerationEventData }} parts
 * @returns {{ state: GenerationState, effects: EffectData[] }}
 */
function step({ state, event }) {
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
const SwitchPhase = Object.freeze({
  IDLE: "idle",
  STOPPING: "stopping",
  ACTIVATING: "activating",
  RESTORING: "restoring",
  DONE: "done"
});

/** What happened in a switch. */
const SwitchEvent = Object.freeze({
  SWITCH: "switch",
  STOPPED: "stopped",
  ACTIVATED: "activated",
  ACTIVATE_FAILED: "activate-failed",
  RESTORED: "restored"
});

/**
 * @typedef {object} SwitchState
 * @property {string} phase One of `SwitchPhase`.
 * @property {string} name The entrypoint.
 * @property {boolean} hasPrevious Whether a generation ran before, which a failure brings back.
 * @property {boolean} [isActivated] Once done: whether the next generation runs.
 * @property {boolean} [isRestored] Once done after a failure: whether the previous one runs again.
 */

/** @type {Record<string, string[]>} The switch's legal moves, event by the phases it applies in */
const SWITCH_EVENT_PHASES = {
  [SwitchEvent.SWITCH]: [SwitchPhase.IDLE],
  [SwitchEvent.STOPPED]: [SwitchPhase.STOPPING],
  [SwitchEvent.ACTIVATED]: [SwitchPhase.ACTIVATING],
  [SwitchEvent.ACTIVATE_FAILED]: [SwitchPhase.ACTIVATING],
  [SwitchEvent.RESTORED]: [SwitchPhase.RESTORING]
};

/**
 * @param {{ state: SwitchState, event: { type: string, isRestored?: boolean } }} parts
 * @returns {{ state: SwitchState, effects: EffectData[] }} The next step of replacing a generation: stop the previous,
 *   activate the next, and bring the previous back when the next fails
 */
function stepSwitch({ state, event }) {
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

module.exports = {
  Effect,
  ClockGeneration,
  GenerationEvent,
  SwitchEvent,
  SwitchPhase,
  step,
  stepSwitch
};
