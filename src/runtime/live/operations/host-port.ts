// What `host/generations.cjs` reads of the registry: the open operations of an entrypoint, as views; each that ends;
// the end of one; and a swap

import { AbortCause, OperationKind } from "./kinds.ts";
import type { Operation } from "./kinds.ts";
import type { createOperations } from "./registry.ts";

function viewOf({ id, name, scope, generation, kind, origin, startedAt, signal, maxMinutes }: Operation) {
  return {
    id: String(id),
    name,
    scope: scope ?? "",
    generation,
    kind,
    origin,
    startedAt,
    cutOffMinutes: signal.reason === AbortCause.MAX_HOLD ? maxMinutes : undefined
  };
}

/** A resource is no work to wait for, so it is not listed. */
function isWork({ kind }: Operation) {
  return kind !== OperationKind.RESOURCE;
}

/** The registry as the host asks it. */
export function createOperationsPort(registry: ReturnType<typeof createOperations>) {
  return {
    running: (scope: string) =>
      registry
        .running()
        .filter(operation => isWork(operation) && operation.scope === scope)
        .map(viewOf),
    onSettled: (scope: string, callback: (view: ReturnType<typeof viewOf>) => void) =>
      registry.onSettled(operation => {
        if (isWork(operation) && operation.scope === scope) {
          callback(viewOf(operation));
        }
      }),
    end(view: { id: string }) {
      const operation = registry.running().find(({ id }) => String(id) === view.id);
      if (operation) {
        registry.endOperation(operation);
      }
    },
    swapped: registry.swapped
  };
}
