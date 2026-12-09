// The constants a host reads are written twice, as it may not import the runtime's CommonJS; and the session's registry
// must answer what `runDetached` and `holdResource` ask of one
import assert from "node:assert/strict";
import { test } from "node:test";

import type { OperationsHost } from "#native/operations/unswapped.ts";
import { OPERATIONS_MEMBER as RUNTIME_MEMBER } from "#runtime/live/operations/invocations.ts";
import * as runtime from "#runtime/live/operations/kinds.ts";
import type { createOperations } from "#runtime/live/operations/registry.ts";
import {
  AbortCause,
  Continuity,
  DEFAULT_MAX_OPERATION_MINUTES,
  OperationKind,
  OPERATIONS_MEMBER
} from "#shared/native/operations/types.ts";

/** Fails to type-check when the session's registry no longer answers what the library asks. */
export function asHost(registry: ReturnType<typeof createOperations>) {
  const host: OperationsHost = registry;
  return host;
}

test("the runtime and the library name the same things the same way", () => {
  assert.deepEqual({ ...runtime.AbortCause }, AbortCause);
  assert.deepEqual({ ...runtime.OperationKind }, OperationKind);
  assert.deepEqual({ ...runtime.SwapPolicy }, Continuity);
  assert.equal(runtime.DEFAULT_MAX_OPERATION_MINUTES, DEFAULT_MAX_OPERATION_MINUTES);
  assert.equal(RUNTIME_MEMBER, OPERATIONS_MEMBER);
});
