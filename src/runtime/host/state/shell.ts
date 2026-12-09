// What the generations' shell does around `generation-step.cjs`: applying an event to a generation, reading a refusal,
// and driving a switch until it is done

import { runEffects } from "./effects.ts";
import { Effect, step, stepSwitch, SwitchEvent, SwitchPhase } from "./generation-step.ts";
import type { EffectData } from "./generation-step.ts";
import { fail, ok, Reason } from "./result.ts";

/**
 *
 */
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
    phase?: import("./states.ts").Phase | undefined;
    operations?: import("./operation-step.ts").OperationInfo[] | undefined;
    isDeactivateDeferred?: boolean | undefined;
  };
  name: string;
  event: import("./generation-step.ts").GenerationEventData;
}): EffectData[] {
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

/** @returns The refusal in them, if any */
export function refusal(effects: EffectData[]): import("./result.ts").Result<never> | undefined {
  const refused = effects.find(({ type }) => type === Effect.REFUSE);
  if (refused === undefined) {
    return undefined;
  }

  const { reason, from, to } = refused;
  const kind = reason as import("./result.ts").ReasonKind;
  return fail({
    kind,
    message:
      kind === Reason.NOT_RUNNING
        ? "The entrypoint is not running"
        : `A generation cannot go from ${from ?? "nothing"} to ${to}`
  });
}

/** @param parts - `asked` is the effect that answered, `isOk` whether it worked. */
function nextEvent({ asked, isOk }: { asked: string; isOk: boolean }): {
  type: string;
  isRestored?: boolean;
} {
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
  log: import("../log.ts").Log;
}): Promise<
  import("./result.ts").Result<import("./generation-step.ts").SwitchState & { failure?: import("./result.ts").Failure }>
> {
  let switching: import("./generation-step.ts").SwitchState & { failure?: import("./result.ts").Failure } = {
    phase: SwitchPhase.IDLE,
    name,
    hasPrevious
  };

  let event: {
    type: string;
    isRestored?: boolean;
  } = { type: SwitchEvent.SWITCH };
  while (switching.phase !== SwitchPhase.DONE) {
    const { state, effects } = stepSwitch({
      state: switching,
      event
    });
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
