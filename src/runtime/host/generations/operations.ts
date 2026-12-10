// The operations a generation leaves running when it stops: which it has, and what happens to each until it settles

import { runEffects } from "#runtime/host/state/effects.ts";
import { GenerationEvent } from "#runtime/host/state/generation/names.ts";
import type { GenerationEventData } from "#runtime/host/state/generation/names.ts";
import { ReportEvent } from "#runtime/host/state/generation/operation-step.ts";
import type { OperationInfo } from "#runtime/host/state/generation/operation-step.ts";
import { advance } from "#runtime/host/state/generation/shell.ts";
import type { Handlers } from "#runtime/host/state/generation/shell.ts";
import type { Running } from "#runtime/host/state/generation/types.ts";

import type { GenerationsScope } from "./scope.ts";

/** Watches the operations of the generations. */
export function createOperationWatch({
  scope: { operations, report, lingering, log },
  handlersOf
}: {
  scope: GenerationsScope;
  handlersOf: (parts: { entry: Running; name: string }) => Handlers;
}) {
  /**
   * Feeds the machine what happens to an operation after its generation stopped: settling and running out of time.
   */
  async function operate({ entry, name, event }: { entry: Running; name: string; event: GenerationEventData }) {
    const ended = (entry.operations ?? []).find(({ id }) => id === event.operationId);
    if (ended) {
      report({
        event: event.type === GenerationEvent.OPERATION_EXPIRED ? ReportEvent.CUT_OFF : ReportEvent.SETTLED,
        name: ended.name,
        kind: ended.kind
      });
    }

    const effects = advance({
      entry,
      name,
      event
    });
    await runEffects({
      effects,
      handlers: handlersOf({
        entry,
        name
      }),
      log
    });

    if (entry.isDeactivateDeferred !== true && (entry.operations ?? []).length === 0) {
      lingering.delete(entry);
    }
  }

  /** Listens for an operation to end; the registry holds its bound, and says when that is what ended it. */
  function watchOperation({
    entry,
    name,
    operation
  }: {
    entry: Running;
    name: string;
    operation: OperationInfo | undefined;
  }) {
    if (operation === undefined || operations === undefined) {
      return;
    }

    const { id } = operation;
    /**
     * Tells the machine that the operation ended.
     * @param minutes - The bound it ran past, if that ended it
     */
    function ended(minutes?: number | undefined) {
      void operate({
        entry,
        name,
        event:
          minutes === undefined
            ? {
                type: GenerationEvent.OPERATION_SETTLED,
                operationId: id
              }
            : {
                type: GenerationEvent.OPERATION_EXPIRED,
                operationId: id,
                minutes
              }
      });
    }

    const stopListening = operations.onSettled(name, settled => {
      if (settled.id !== id) {
        return;
      }

      stopListening();
      ended(settled.cutOffMinutes);
    });
    // It may have settled between the look that found it and this, as the stop's earlier steps take turns
    const isGone = !operations.running(name).some(open => open.id === id);
    if (isGone) {
      stopListening();
      ended();
    }
  }

  /**
   * Tells the machine which operations of the generation are open, so its stop knows what to leave alive.
   * @returns The effects that watch them
   */
  function adoptOperations({ entry, name }: { entry: Running; name: string }) {
    // One an earlier stop left running is that generation's to wait for, not this one's too
    const held = new Set([...lingering].flatMap(({ operations: open = [] }) => open.map(({ id }) => id)));
    return (operations?.running(name) ?? [])
      .filter(({ id, generation }) => generation <= entry.generation && !held.has(id))
      .flatMap(({ id, name: label, kind, origin, startedAt }) =>
        advance({
          entry,
          name,
          event: {
            type: GenerationEvent.OPERATION_OPEN,
            operation: {
              id,
              name: label,
              kind,
              origin,
              startedAt
            }
          }
        })
      );
  }

  return {
    watchOperation,
    adoptOperations
  };
}
