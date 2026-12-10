// The pure core of replacing a generation: stop the previous, activate the next, bring the previous back on a failure

import { Reason } from "#runtime/host/state/result.ts";

import { ClockGeneration, Effect } from "./names.ts";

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

/** Where one switch is. */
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
 * Moves a switch by one event.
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
}) {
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
