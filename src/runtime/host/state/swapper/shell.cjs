// @ts-check
// The swapper's shell around `step.cjs`: applies an event to the state it keeps, runs the effects it asks for, and
// reads what they answered. The swapper only wires what each effect does
"use strict";
const { runEffects } = require("../effects.cjs");
const { step } = require("./step.cjs");

/** @typedef {import("./step.cjs").SwapperEffectData} SwapperEffectData */
/** @typedef {import("./step.cjs").SwapperEventData} SwapperEventData */

/**
 * Steps the state the swapper keeps by one event, writing it back in place so a state handed over stays the same object.
 * @param {{ state: import("../states.cjs").SwapperState, event: SwapperEventData }} parts
 * @returns {SwapperEffectData[]} What the event asks for
 */
function apply({ state, event }) {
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
 * @param {{ state: import("../states.cjs").SwapperState, event: SwapperEventData, handlers: Record<string, (effect: SwapperEffectData) => unknown>, log: import("../../log.cjs").Log }} parts
 * @returns {ReturnType<typeof runEffects>} What each effect answered
 */
function dispatch({ state, event, handlers, log }) {
  return runEffects({
    effects: apply({
      state,
      event
    }),
    handlers,
    log
  });
}

/**
 * @param {{ outcomes: Awaited<ReturnType<typeof runEffects>>, type: string }} parts
 * @returns {Awaited<ReturnType<typeof runEffects>>[number] | undefined} What the effect of that type answered
 */
function answerOf({ outcomes, type }) {
  return outcomes.find(({ effect }) => effect.type === type);
}

module.exports = {
  answerOf,
  apply,
  dispatch
};
