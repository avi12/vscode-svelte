// The thin shell under `generation/step.cjs`: runs a list of effects in order, and keeps what each one threw as a result

import { describeError } from "#runtime/host/log.ts";
import type { Log } from "#runtime/host/log.ts";
import { Effect } from "#runtime/host/state/generation/names.ts";

import { fail, ok, Reason } from "./result.ts";
import type { ReasonKind, Result } from "./result.ts";
import { SwapperEffect } from "./swapper/names.ts";

/** What every effect says of itself, whichever machine asks for it. */
interface AnyEffect {
  type: string;
  onError?: string | undefined;
}

interface Outcome<Asked> {
  effect: Asked;
  result: Result<unknown>;
}

/** Which reason an effect's throw is reported as; the rest are `STOP_FAILED`. */

const FAILURE_KINDS: Record<string, ReasonKind> = {
  [Effect.DEACTIVATE]: Reason.DEACTIVATE_FAILED,
  [Effect.ACTIVATE_NEXT]: Reason.ACTIVATE_FAILED,
  [Effect.ACTIVATE_PREVIOUS]: Reason.ACTIVATE_FAILED,
  [SwapperEffect.IMPORT_ENTRY]: Reason.LOAD_FAILED
};

/**
 * Runs the effects one after the other; one that throws is captured and the rest still run, so a teardown finishes.
 * An effect that carries `onError` has its throw logged with that line.
 * @returns What each effect answered, in order; a handler may answer a `Result` of its own
 */
export async function runEffects<Asked extends AnyEffect>({
  effects,
  handlers,
  log
}: {
  effects: Asked[];
  /** One per effect type */
  handlers: Record<string, (effect: Asked) => unknown>;
  log: Log;
}) {
  const outcomes: Outcome<Asked>[] = [];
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

function isResult(value: unknown): value is Result<unknown> {
  return typeof value === "object" && value !== null && "ok" in value && typeof value.ok === "boolean";
}
