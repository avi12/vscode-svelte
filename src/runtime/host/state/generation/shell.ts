// What the generations' shell does around `generation/step.cjs`: applying an event to a generation, reading a refusal,
// and driving a switch until it is done

import type { Log } from "#runtime/host/log.ts";
import { runEffects } from "#runtime/host/state/effects.ts";
import { fail, ok, Reason } from "#runtime/host/state/result.ts";
import type { Failure } from "#runtime/host/state/result.ts";
import type { Phase } from "#runtime/host/state/states.ts";

import { Effect } from "./names.ts";
import type { EffectData } from "./names.ts";
import type { GenerationEventData } from "./names.ts";
import type { OperationInfo } from "./operation-step.ts";
import { step } from "./step.ts";
import { stepSwitch, SwitchEvent, SwitchPhase } from "./switch.ts";
import type { SwitchState } from "./switch.ts";

/** One handler per effect type. */
export type Handlers = Record<string, (effect: EffectData) => unknown>;

/** The effects of a switch that run something whose answer is the next event. */

const ASKS: Set<string> = new Set([Effect.STOP_ENTRY, Effect.ACTIVATE_NEXT, Effect.ACTIVATE_PREVIOUS]);

/**
 * Moves a generation by one event and writes its phase back.
 * @returns What the move asks for; a refused move asks only for `Refuse`
 */
export function advance({
  entry,
  name,
  event
}: {
  entry: {
    generation: number;
    phase?: Phase | undefined;
    operations?: OperationInfo[] | undefined;
    isDeactivateDeferred?: boolean | undefined;
  };
  name: string;
  event: GenerationEventData;
}) {
  const { state, effects } = step({
    state: {
      name,
      generation: entry.generation,
      phase: entry.phase,
      operations: entry.operations ?? [],
      isDeactivateDeferred: entry.isDeactivateDeferred === true
    },
    event
  });
  entry.phase = state.phase;
  entry.operations = state.operations;
  entry.isDeactivateDeferred = state.isDeactivateDeferred;
  return effects;
}

/**
 * The refusal among the effects, as a failure.
 * @returns The refusal in them, if any
 */
export function refusal(effects: EffectData[]) {
  const refused = effects.find(({ type }) => type === Effect.REFUSE);
  if (refused === undefined) {
    return undefined;
  }

  const { reason: kind = Reason.ILLEGAL_TRANSITION, from, to } = refused;
  return fail({
    kind,
    message:
      kind === Reason.NOT_RUNNING
        ? "The entrypoint is not running"
        : `A generation cannot go from ${from ?? "nothing"} to ${to}`
  });
}

/**
 * The event that follows what an effect answered.
 * @param parts - `asked` is the effect that answered, `isOk` whether it worked.
 */
function nextEvent({ asked, isOk }: { asked: string; isOk: boolean }) {
  if (asked === Effect.STOP_ENTRY) {
    return { type: SwitchEvent.STOPPED };
  }

  if (asked === Effect.ACTIVATE_NEXT) {
    return { type: isOk ? SwitchEvent.ACTIVATED : SwitchEvent.ACTIVATE_FAILED };
  }

  return {
    type: SwitchEvent.RESTORED,
    isRestored: isOk
  };
}

/**
 * Runs a switch step by step: each step's effects run in order, and what the last asking one answered is the next event.
 * @returns The finished switch with why the next generation failed, if it did; a refusal when the machine was misdriven
 */
export async function runSwitch({
  name,
  hasPrevious,
  handlers,
  log
}: {
  name: string;
  hasPrevious: boolean;
  handlers: Handlers;
  log: Log;
}) {
  let switching: SwitchState & { failure?: Failure } = {
    phase: SwitchPhase.IDLE,
    name,
    hasPrevious
  };

  let event: {
    type: string;
    isRestored?: boolean;
  } = { type: SwitchEvent.SWITCH };
  while (switching.phase !== SwitchPhase.DONE) {
    const stepped = stepSwitch({
      state: switching,
      event
    });
    const { state } = stepped;
    const effects: EffectData[] = stepped.effects;
    switching = {
      ...switching,
      ...state
    };
    const refused = refusal(effects);
    if (refused) {
      return refused;
    }

    const outcomes = await runEffects({
      effects,
      handlers,
      log
    });
    const answered = outcomes.findLast(({ effect }) => ASKS.has(effect.type));
    if (answered === undefined) {
      continue;
    }

    const { result } = answered;
    const hasNextFailed = answered.effect.type === Effect.ACTIVATE_NEXT && !result.ok;
    if (hasNextFailed) {
      switching.failure = result.error;
    }

    // Stopping is not asked about: whatever it threw, the next one is activated
    event = nextEvent({
      asked: answered.effect.type,
      isOk: answered.effect.type === Effect.STOP_ENTRY || result.ok
    });
  }

  return ok(switching);
}
