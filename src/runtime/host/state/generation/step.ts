// The pure core of a generation's life: `step({ state, event })` answers the next state and the effects to run, as data.
// `GENERATION_MOVES` in `states.cjs` stays the one list of legal moves; a move it refuses becomes a `Refuse` effect

import { Reason } from "#runtime/host/state/result.ts";
import { GenerationPhase, isLegalPhase } from "#runtime/host/state/states.ts";
import type { Phase } from "#runtime/host/state/states.ts";

import { ClockGeneration, Effect, GenerationEvent } from "./names.ts";
import type { EffectData, GenerationEventData, GenerationState } from "./names.ts";
import { mustDefer, stepOperation } from "./operation-step.ts";

/**
 * Lists what stopping a generation undoes.
 * @returns What stopping undoes, in order; every one runs even when an earlier one threw. With operations
 * open, registrations are disposed now but `deactivate` and the operations' handles wait for the last to settle
 */
function teardown({ state, isForced }: { state: GenerationState; isForced?: boolean | undefined }) {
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
 * Marks a stopping generation that still owes `deactivate`.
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
}) {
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
 * Moves a generation to a phase, if the table allows it.
 * @param parts - `effects` run if the move is legal
 */
function move({ state, to, effects }: { state: GenerationState; to: Phase; effects: EffectData[] }) {
  if (
    !isLegalPhase({
      from: state.phase,
      to
    })
  ) {
    const isAbsent = state.phase === undefined;
    const isStopOfNothing = isAbsent && to === GenerationPhase.STOPPING;
    const refusal: EffectData[] = [
      {
        type: Effect.REFUSE,
        reason: isStopOfNothing ? Reason.NOT_RUNNING : Reason.ILLEGAL_TRANSITION,
        from: state.phase,
        to
      }
    ];
    return {
      state,
      effects: refusal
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

/** Moves a generation by one event. */
export function step(parts: { state: GenerationState; event: GenerationEventData }) {
  const stepped: {
    state: GenerationState;
    effects: EffectData[];
  } = stepEvent(parts);
  return stepped;
}

function stepEvent({ state, event }: { state: GenerationState; event: GenerationEventData }) {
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
