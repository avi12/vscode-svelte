// The swapper's shell around `step.cjs`: applies an event to the state it keeps, runs the effects it asks for, and
// reads what they answered. The swapper only wires what each effect does

import { runEffects } from "../effects.ts";
import { step } from "./step.ts";
import type { SwapperEffectData } from "./step.ts";
import type { SwapperEventData } from "./step.ts";

/**
 * Steps the state the swapper keeps by one event, writing it back in place so a state handed over stays the same object.
 * @returns What the event asks for
 */
export function apply({
  state,
  event
}: {
  state: import("../states.ts").SwapperState;
  event: SwapperEventData;
}): SwapperEffectData[] {
  const stepped = step({
    state,
    event
  });
  state.entries = stepped.state.entries;
  state.edits = stepped.state.edits;
  state.isReconfigureNeeded = stepped.state.isReconfigureNeeded;
  return stepped.effects;
}

/**
 * Applies an event, then runs what it asks for in order.
 * @returns What each effect answered
 */
export function dispatch({
  state,
  event,
  handlers,
  log
}: {
  state: import("../states.ts").SwapperState;
  event: SwapperEventData;
  handlers: Record<string, (effect: SwapperEffectData) => unknown>;
  log: import("../../log.ts").Log;
}): ReturnType<typeof runEffects> {
  return runEffects({
    effects: apply({
      state,
      event
    }),
    handlers,
    log
  });
}

/** @returns What the effect of that type answered */
export function answerOf({
  outcomes,
  type
}: {
  outcomes: Awaited<ReturnType<typeof runEffects>>;
  type: string;
}): Awaited<ReturnType<typeof runEffects>>[number] | undefined {
  return outcomes.find(({ effect }) => effect.type === type);
}
