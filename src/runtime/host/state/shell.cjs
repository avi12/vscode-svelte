// @ts-check
// What the generations' shell does around `generation-step.cjs`: applying an event to a generation, reading a refusal,
// and driving a switch until it is done
"use strict";
const { runEffects } = require("./effects.cjs");
const { Effect, step, stepSwitch, SwitchEvent, SwitchPhase } = require("./generation-step.cjs");
const { fail, ok, Reason } = require("./result.cjs");

/** @typedef {import("./generation-step.cjs").EffectData} EffectData */
/** @typedef {Record<string, (effect: EffectData) => unknown>} Handlers */

/** The effects of a switch that run something whose answer is the next event. */
/** @type {Set<string>} */
const ASKS = new Set([Effect.STOP_ENTRY, Effect.ACTIVATE_NEXT, Effect.ACTIVATE_PREVIOUS]);

/**
 * Moves a generation by one event and writes its phase back.
 * @param {{ entry: { generation: number, phase?: import("./states.cjs").Phase | undefined, operations?: import("./operation-step.cjs").OperationInfo[] | undefined, isDeactivateDeferred?: boolean | undefined }, name: string, event: import("./generation-step.cjs").GenerationEventData }} parts
 * @returns {EffectData[]} What the move asks for; a refused move asks only for `Refuse`
 */
function advance({ entry, name, event }) {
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
 * @param {EffectData[]} effects
 * @returns {import("./result.cjs").Result<never> | undefined} The refusal in them, if any
 */
function refusal(effects) {
  const refused = effects.find(({ type }) => type === Effect.REFUSE);
  if (refused === undefined) {
    return undefined;
  }

  const { reason, from, to } = refused;
  const kind = /** @type {import("./result.cjs").ReasonKind} */ (reason);
  return fail({
    kind,
    message:
      kind === Reason.NOT_RUNNING
        ? "The entrypoint is not running"
        : `A generation cannot go from ${from ?? "nothing"} to ${to}`
  });
}

/**
 * @param {{ asked: string, isOk: boolean }} parts `asked` is the effect that answered, `isOk` whether it worked.
 * @returns {{ type: string, isRestored?: boolean }}
 */
function nextEvent({ asked, isOk }) {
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
 * @param {{ name: string, hasPrevious: boolean, handlers: Handlers, log: import("../log.cjs").Log }} parts
 * @returns {Promise<import("./result.cjs").Result<import("./generation-step.cjs").SwitchState & { failure?: import("./result.cjs").Failure }>>}
 *   The finished switch with why the next generation failed, if it did; a refusal when the machine was misdriven
 */
async function runSwitch({ name, hasPrevious, handlers, log }) {
  /** @type {import("./generation-step.cjs").SwitchState & { failure?: import("./result.cjs").Failure }} */
  let switching = {
    phase: SwitchPhase.IDLE,
    name,
    hasPrevious
  };
  /** @type {{ type: string, isRestored?: boolean }} */
  let event = { type: SwitchEvent.SWITCH };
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

module.exports = {
  advance,
  refusal,
  runSwitch
};
