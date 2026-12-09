// Long-lived work that a swap must not cut short: uploads, sync loops, pollers, server loops, child processes,
// sessions, indexing. It is an operation of the runtime's registry, so only the user, the end of the extension or the
// time limit stops it
import { AbortCause, Continuity, OperationKind, Reuse } from "#shared/native/operations/types.ts";
import type { DetachedParts, OperationView } from "#shared/native/operations/types.ts";

import { createPort, isPromise, operationsHost } from "./store.ts";
import type { Operation } from "./store.ts";

function isDetached({ kind }: Operation) {
  return kind === OperationKind.DETACHED;
}

function viewOf(operation: Operation) {
  const { value } = operation;
  const view: OperationView = {
    name: operation.name,
    id: operation.id,
    startedAt: operation.startedAt,
    done: isPromise(value) ? value : operation.done,
    port: guard =>
      createPort({
        operation,
        guard
      }),
    cancel: () =>
      operationsHost().abort({
        operation,
        reason: AbortCause.USER
      })
  };
  return view;
}

/**
 * Runs `task` as a named operation that outlives swaps. `reuse: "name"` returns the running operation of that name
 * instead of starting another.
 *
 * @example a stream consumer: `runDetached({ name: "upload", task: ({ signal }) => pipeline(source, sink, { signal }) })`
 * @example a poller: `runDetached({ name: "poll", task: async ({ signal }) => { while (!signal.aborted) { await tick(signal); } } })`
 */
export function runDetached<Result>({ name, task, reuse, isResult, maxMinutes }: DetachedParts<Result>) {
  const registry = operationsHost();
  const existing = reuse === Reuse.BY_NAME ? registry.running(name).find(isDetached) : undefined;
  if (existing) {
    // The first caller's result may be any type, so a second caller says which it accepts
    const reused = viewOf(existing).done.then(value => {
      if (isResult?.(value)) {
        return value;
      }

      throw new TypeError(`The running "${name}" did not end with the result this caller expects`);
    });
    return Object.assign(viewOf(existing), {
      isReused: true,
      done: reused
    });
  }

  const operation = registry.open({
    name,
    kind: OperationKind.DETACHED,
    policy: Continuity.KEEP,
    maxMinutes
  });
  const port = operation.port();
  const done = Promise.resolve()
    .then(() =>
      registry.run({
        operation,
        task: () =>
          task({
            signal: operation.signal,
            post: port.send
          })
      })
    )
    .finally(() => registry.endOperation(operation));
  operation.value = done;
  return Object.assign(viewOf(operation), {
    isReused: false,
    done
  });
}

/** What runs now, for new code to find: `operations.running("upload")?.done`, or its port. */
export const operations = {
  running(name: string) {
    const operation = operationsHost().running(name).find(isDetached);
    return operation && viewOf(operation);
  },
  all: () => operationsHost().running().filter(isDetached).map(viewOf)
};
