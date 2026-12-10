// A long-lived resource (a child process, a socket, a session, a server) that outlives a generation until it is
// released, with a policy for what the next generation gets. It is an operation of the runtime's registry
import * as z from "zod";

import { createGuard } from "#lib/zod-guard.ts";
import { AbortCause, Continuity, OperationKind } from "#shared/native/operations/types.ts";
import type { HeldResource, ResourceSpec } from "#shared/native/operations/types.ts";

import { createPort, functionSchema, isPromise, operationsHost } from "./store.ts";
import type { Operation } from "./store.ts";

/** What an operation of a resource keeps: the resource, and the one way to close it. */
const holderSchema = z.object({
  resource: z.unknown(),
  close: functionSchema<() => Promise<void>>()
});
const isHolder = createGuard(holderSchema);

/** Keeps a resource's operation apart from other work of the same name. */
const KEY_PREFIX = "resource:";

/**
 * The holder of an operation once its resource is open; none when opening failed. The operation's value is the promise
 * of it, set before anything is awaited, so a second caller waits for the resource being opened and opens no other.
 */
async function holderOf({ value }: Operation) {
  if (!isPromise(value)) {
    return undefined;
  }

  const holder: unknown = await value.catch(() => undefined);
  return isHolder(holder) ? holder : undefined;
}

async function open<Resource>({ spec, signal }: { spec: ResourceSpec<Resource>; signal: AbortSignal }) {
  const resource = await spec.open(signal);
  let closing: Promise<void> | undefined;
  return {
    resource,
    close: () => (closing ??= (async () => spec.close(resource))())
  };
}

/**
 * Opens the resource called `name`, or takes the one an earlier generation left (`KEEP`, `TRANSFER`).
 * `CLOSE_ON_SWAP` closes it at the next swap, and `release()` closes any of them. A stored value that
 * `isResource` rejects is closed unseen and replaced.
 *
 * @example a child process: `holdResource({ name: "server", continuity: Continuity.KEEP, open: () => spawn(...), ... })`
 * @example a session: `Continuity.TRANSFER`, then `held.port(isSessionState).latest()` gives the state to resume
 */
export async function holdResource<Resource>(spec: ResourceSpec<Resource>) {
  const registry = operationsHost();
  const key = `${KEY_PREFIX}${spec.name}`;
  // Looked up anew after each wait, as another caller may have opened, replaced or released it meanwhile. Nothing is
  // awaited between finding none and opening one
  for (let found = registry.byKey(key); found; found = registry.byKey(key)) {
    const holder = await holderOf(found);
    if (registry.byKey(key) !== found) {
      continue;
    }

    const resource = found.policy === Continuity.CLOSE_ON_SWAP ? undefined : holder?.resource;
    if (spec.isResource(resource)) {
      return describe({
        operation: found,
        resource,
        isTaken: true
      });
    }

    registry.endOperation(found);
    await holder?.close();
  }

  const operation = registry.open({
    name: spec.name,
    key,
    kind: OperationKind.RESOURCE,
    policy: spec.continuity,
    // One ended while still opening is closed as soon as it is open
    onEnd: async ended => (await holderOf(ended))?.close()
  });
  const opening = open({
    spec,
    signal: operation.signal
  });
  operation.value = opening;
  try {
    const { resource } = await opening;
    return describe({
      operation,
      resource,
      isTaken: false
    });
  } catch (error) {
    registry.endOperation(operation);
    throw error;
  }
}

function describe<Resource>({
  operation,
  resource,
  isTaken
}: {
  operation: Operation;
  resource: Resource;
  isTaken: boolean;
}) {
  const held: HeldResource<Resource> = {
    name: operation.name,
    resource,
    isTaken,
    port: guard =>
      createPort({
        operation,
        guard
      }),
    async release() {
      operationsHost().abort({
        operation,
        reason: AbortCause.SHUTDOWN
      });
      await (await holderOf(operation))?.close();
    }
  };
  return held;
}
