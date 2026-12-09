// The slot that detached operations and held resources live in: plain data on `globalThis`, so a swapped module
// and the runtime's session see the same ones
import { OPERATIONS_SLOT } from "#shared/native/operations/key.cjs";
import { isOperationsState } from "#shared/native/operations/types.ts";
import type {
  OperationPort,
  OperationRecord,
  OperationsState,
  PortListener,
  ResourceRecord
} from "#shared/native/operations/types.ts";

/** The state, made on first use; one written by another version of the code that does not fit is replaced. */
export function operationsState(host: object = globalThis) {
  const slots: unknown = Object(host);
  const found: unknown = Object(slots)[OPERATIONS_SLOT];
  if (isOperationsState(found)) {
    return found;
  }

  const fresh: OperationsState = {
    running: new Map<string, OperationRecord>(),
    resources: new Map<string, ResourceRecord>(),
    counter: {
      next: 1
    }
  };
  Object(slots)[OPERATIONS_SLOT] = fresh;
  return fresh;
}

/** What a port reads from and writes to. */
export interface PortSource {
  latest: {
    value: unknown;
    has: boolean;
  };
  listeners: Set<PortListener<unknown>>;
}

/** A typed view of a source; values the guard rejects are never read, so a changed shape cannot leak through. */
export function createPort<Value>({
  source,
  guard
}: {
  source: PortSource;
  guard: (value: unknown) => value is Value;
}) {
  function isAccepted(value: unknown): value is Value {
    return guard(value);
  }
  const port: OperationPort<Value> = {
    post(value) {
      source.latest = {
        value,
        has: true
      };
      for (const listener of source.listeners) {
        listener(value);
      }
    },
    latest: () => (source.latest.has && isAccepted(source.latest.value) ? source.latest.value : undefined),
    subscribe(listener) {
      function wrapped(value: unknown) {
        if (isAccepted(value)) {
          listener(value);
        }
      }
      source.listeners.add(wrapped);

      if (source.latest.has) {
        wrapped(source.latest.value);
      }

      return () => source.listeners.delete(wrapped);
    }
  };
  return port;
}
