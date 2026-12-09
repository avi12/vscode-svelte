// A long-lived resource (a child process, a socket, a session, a server) that outlives a generation until it is
// released, with a policy for what the next generation gets
import * as z from "zod";

import { createGuard } from "#lib/zod-guard.ts";
import { AbortCause, GENERATION_HOST_SLOT } from "#shared/native/operations/key.cjs";
import { Continuity } from "#shared/native/operations/types.ts";
import type { GenerationHost, ResourceRecord, ResourceSpec } from "#shared/native/operations/types.ts";

import { createPort, operationsState } from "./store.ts";

const isRetireHost = createGuard(
  z.object({ onRetire: z.custom<GenerationHost["onRetire"]>(value => typeof value === "function") })
);

function generationHost() {
  const found: unknown = Object(globalThis)[GENERATION_HOST_SLOT];
  return isRetireHost(found) ? found : undefined;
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
  const { resources } = operationsState();
  const found = resources.get(spec.name);
  const kept = found?.continuity === Continuity.CLOSE_ON_SWAP ? undefined : found;
  if (kept && spec.isResource(kept.value)) {
    return describe({
      spec,
      record: kept,
      value: kept.value,
      isTaken: true
    });
  }

  await found?.close();

  const controller = new AbortController();
  const value = await spec.open(controller.signal);
  const record: ResourceRecord = {
    name: spec.name,
    continuity: spec.continuity,
    value,
    controller,
    latest: {
      value: undefined,
      has: false
    },
    listeners: new Set(),
    async close() {
      if (resources.get(spec.name) === record) {
        resources.delete(spec.name);
      }

      controller.abort(AbortCause.SHUTDOWN);
      await spec.close(value);
    }
  };
  resources.set(spec.name, record);

  if (spec.continuity === Continuity.CLOSE_ON_SWAP) {
    generationHost()?.onRetire(() => record.close().catch(() => undefined));
  }

  return describe({
    spec,
    record,
    value,
    isTaken: false
  });
}

function describe<Resource>({
  spec,
  record,
  value,
  isTaken
}: {
  spec: ResourceSpec<Resource>;
  record: ResourceRecord;
  value: Resource;
  isTaken: boolean;
}) {
  return {
    name: spec.name,
    resource: value,
    isTaken,
    port: <State>(guard: (value: unknown) => value is State) =>
      createPort({
        source: record,
        guard
      }),
    release: () => record.close()
  };
}
