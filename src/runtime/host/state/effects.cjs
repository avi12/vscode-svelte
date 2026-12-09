// @ts-check
// The thin shell under `generation-step.cjs`: runs a list of effects in order, and keeps what each one threw as a result
"use strict";
const { describeError } = require("../log.cjs");
const { Effect } = require("./generation-step.cjs");
const { SwapperEffect } = require("./swapper/names.cjs");
const { fail, ok, Reason } = require("./result.cjs");

/** @typedef {import("./generation-step.cjs").EffectData} EffectData */
/** @typedef {import("./swapper/names.cjs").SwapperEffectData} SwapperEffectData */
/** @typedef {{ effect: EffectData | SwapperEffectData, result: import("./result.cjs").Result<unknown> }} Outcome */

/** Which reason an effect's throw is reported as; the rest are `STOP_FAILED`. */
/** @type {Record<string, import("./result.cjs").ReasonKind>} */
const FAILURE_KINDS = {
  [Effect.DEACTIVATE]: Reason.DEACTIVATE_FAILED,
  [Effect.ACTIVATE_NEXT]: Reason.ACTIVATE_FAILED,
  [Effect.ACTIVATE_PREVIOUS]: Reason.ACTIVATE_FAILED,
  [SwapperEffect.IMPORT_ENTRY]: Reason.LOAD_FAILED
};

/**
 * Runs the effects one after the other; one that throws is captured and the rest still run, so a teardown finishes.
 * An effect that carries `onError` has its throw logged with that line.
 * @param {object} parts
 * @param {(EffectData | SwapperEffectData)[]} parts.effects
 * @param {Record<string, (effect: any) => unknown>} parts.handlers One per effect type
 * @param {import("../log.cjs").Log} parts.log
 * @returns {Promise<Outcome[]>} What each effect answered, in order; a handler may answer a `Result` of its own
 */
async function runEffects({ effects, handlers, log }) {
  /** @type {Outcome[]} */
  const outcomes = [];
  for (const effect of effects) {
    const handler = handlers[effect.type];
    if (handler === undefined) {
      outcomes.push({
        effect,
        result: fail({
          kind: Reason.ILLEGAL_TRANSITION,
          message: `No handler for the effect ${effect.type}`
        })
      });
      continue;
    }

    try {
      const answer = await handler(effect);
      outcomes.push({
        effect,
        result: isResult(answer) ? answer : ok(answer)
      });
    } catch (error) {
      if (effect.onError !== undefined) {
        log(`${effect.onError}\n${describeError(error)}`);
      }

      outcomes.push({
        effect,
        result: fail({
          kind: FAILURE_KINDS[effect.type] ?? Reason.STOP_FAILED,
          cause: error
        })
      });
    }
  }

  return outcomes;
}

/**
 * @param {unknown} value
 * @returns {value is import("./result.cjs").Result<unknown>}
 */
function isResult(value) {
  return typeof value === "object" && value !== null && "ok" in value && typeof value.ok === "boolean";
}

module.exports = { runEffects };
