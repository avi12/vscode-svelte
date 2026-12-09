// The registry that detached operations and held resources live in: the one the runtime's session publishes in a
// `globalThis` slot, so a swapped module and the session share it. Where no session runs (a built extension, a test)
// the first use publishes one that never swaps
import * as z from "zod";

import { createGuard } from "#lib/zod-guard.ts";
import { OPERATIONS_SLOT_KEY } from "#shared/native/operations/types.ts";
import type { OperationPort, PortListener } from "#shared/native/operations/types.ts";

import { createUnswappedRegistry } from "./unswapped.ts";
import type { Operation, OperationsHost } from "./unswapped.ts";

export type { Operation, OperationsHost };

/** Tells a promise. */
export const isPromise = createGuard(z.instanceof(Promise));

/** A schema of a function, kept as it is. */
export function functionSchema<Signature>() {
  return z.custom<Signature>(value => value instanceof Function);
}

const operationsHostSchema = z.object({
  open: functionSchema<OperationsHost["open"]>(),
  running: functionSchema<OperationsHost["running"]>(),
  byKey: functionSchema<OperationsHost["byKey"]>(),
  run: functionSchema<OperationsHost["run"]>(),
  endOperation: functionSchema<OperationsHost["endOperation"]>(),
  abort: functionSchema<OperationsHost["abort"]>(),
  dispose: functionSchema<OperationsHost["dispose"]>()
});

const isHost = createGuard(operationsHostSchema);

/** The registry now: the session's, or one made on first use. */
export function operationsHost(host: object = globalThis) {
  const slot = Symbol.for(OPERATIONS_SLOT_KEY);
  const slots: unknown = Object(host);
  const found: unknown = Object(slots)[slot];
  if (isHost(found)) {
    return found;
  }

  const made = createUnswappedRegistry();
  Object(slots)[slot] = made;
  return made;
}

/** Ends everything in flight, for the end of the extension; a swap never calls this. Returns how many were running. */
export function shutdownOperations(host: object = globalThis) {
  const registry = operationsHost(host);
  const count = registry.running().length;
  registry.dispose();
  return count;
}

/** A typed view of an operation's port; values the guard rejects are never read, so a changed shape cannot leak through. */
export function createPort<Value>({
  operation,
  guard
}: {
  operation: Operation;
  guard: (value: unknown) => value is Value;
}) {
  const source = operation.port();
  const port: OperationPort<Value> = {
    post: value => source.send(value),
    latest() {
      const value = source.latest();
      return guard(value) ? value : undefined;
    },
    subscribe(listener: PortListener<Value>) {
      function wrapped(value: unknown) {
        if (guard(value)) {
          listener(value);
        }
      }
      const stop = source.listen(wrapped);
      const latest = source.latest();
      if (latest !== undefined) {
        wrapped(latest);
      }

      return stop;
    }
  };
  return port;
}
