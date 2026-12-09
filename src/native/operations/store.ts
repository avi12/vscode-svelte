// The registry that detached operations and held resources live in: the one the extension's session publishes on the
// `vscode` its code imports, so a swapped module and the session share it. Where no session runs (a built extension)
// the first use makes one that never swaps
import * as vscode from "vscode";
import * as z from "zod";

import { createGuard } from "#lib/zod-guard.ts";
import { OPERATIONS_MEMBER } from "#shared/native/operations/types.ts";
import type { OperationPort, PortListener } from "#shared/native/operations/types.ts";

import { createUnswappedRegistry } from "./unswapped.ts";
import type { Operation, OperationsHost } from "./unswapped.ts";

export type { Operation };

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

/** The registry of code that never swaps, made at its first use. */
let unswapped: OperationsHost | undefined;

/** The registry now: the session's of this extension, or one that never swaps. */
export function operationsHost() {
  const found: unknown = Object(vscode)[OPERATIONS_MEMBER];
  return isHost(found) ? found : (unswapped ??= createUnswappedRegistry());
}

/** Ends everything in flight, for the end of the extension; a swap never calls this. Returns how many were running. */
export function shutdownOperations() {
  const registry = operationsHost();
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
