// Stopping a generation: tearing it down, and reporting what it leaves running

import { runEffects } from "#runtime/host/state/effects.ts";
import { Effect, GenerationEvent } from "#runtime/host/state/generation/names.ts";
import type { EffectData, GenerationEventData } from "#runtime/host/state/generation/names.ts";
import { MILLISECONDS_PER_SECOND, ReportEvent } from "#runtime/host/state/generation/operation-step.ts";
import type { OperationInfo } from "#runtime/host/state/generation/operation-step.ts";
import { advance, refusal } from "#runtime/host/state/generation/shell.ts";
import type { Handlers } from "#runtime/host/state/generation/shell.ts";
import type { Running } from "#runtime/host/state/generation/types.ts";
import { fail, ok, Reason } from "#runtime/host/state/result.ts";

import type { GenerationsScope } from "./scope.ts";

/** What a stop left running, as `dev` is told. */
function describeOperations(operations: OperationInfo[]) {
  const now = Date.now();
  return operations.map(({ name, kind, origin, startedAt }) => ({
    name,
    kind,
    origin,
    seconds: Math.max(0, Math.round((now - startedAt) / MILLISECONDS_PER_SECOND))
  }));
}

/** Stops generations. */
export function createStopping({
  scope: { running, lingering, operations, report, log },
  handlersOf,
  adoptOperations
}: {
  scope: GenerationsScope;
  handlersOf: (parts: { entry: Running; name: string }) => Handlers;
  adoptOperations: (parts: { entry: Running; name: string }) => EffectData[];
}) {
  /**
   * Tears a generation down, whichever way it was asked for, and retires it.
   * @returns A failure when `deactivate` threw, which is cleaned up after all, or when the move was refused
   */
  async function teardown({ entry, name, event }: { entry: Running; name: string; event: GenerationEventData }) {
    const isAdopting = event.type === GenerationEvent.STOP && event.isForced !== true;
    const opened = isAdopting
      ? adoptOperations({
          entry,
          name
        })
      : [];
    const effects = [
      ...opened,
      ...advance({
        entry,
        name,
        event
      })
    ];
    if (entry.isDeactivateDeferred === true) {
      lingering.add(entry);
    }

    const refused = refusal(effects);
    if (refused) {
      return refused;
    }

    running.delete(name);
    const outcomes = await runEffects({
      effects,
      handlers: handlersOf({
        entry,
        name
      }),
      log
    });
    advance({
      entry,
      name,
      event: {
        type: GenerationEvent.TORN_DOWN
      }
    });
    operations?.swapped?.({
      scope: name,
      generation: entry.generation,
      next: entry.generation + 1
    });
    const still = entry.operations ?? [];
    const isLeavingOperations = event.type === GenerationEvent.STOP && event.isForced !== true && still.length > 0;
    if (isLeavingOperations) {
      report({
        event: ReportEvent.SWAPPED,
        operations: describeOperations(still)
      });
    }

    const threw = outcomes.find(({ effect, result }) => effect.type === Effect.DEACTIVATE && !result.ok);
    if (threw && !threw.result.ok) {
      return fail({
        kind: Reason.DEACTIVATE_FAILED,
        cause: threw.result.error.cause
      });
    }

    return ok({ generation: entry.generation });
  }

  /**
   * Stops an entrypoint: `deactivate`, then its subscriptions newest first, then what it registered.
   * @returns A failure when `deactivate` threw, which is cleaned up after all, or when nothing ran
   */
  async function stop({ name, isForced = false }: { name: string; isForced?: boolean }) {
    const stopping = running.get(name);
    if (!stopping) {
      return fail({
        kind: Reason.NOT_RUNNING,
        message: `${name} is not running`
      });
    }

    return teardown({
      entry: stopping,
      name,
      event: {
        type: GenerationEvent.STOP,
        isForced
      }
    });
  }

  return {
    teardown,
    stop
  };
}
