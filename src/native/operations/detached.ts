// Long-lived work that a swap must not cut short: uploads, sync loops, pollers, server loops, child processes,
// sessions, indexing. It runs outside the generation that started it, so only the user, the end of the extension or
// the time limit stops it
import { AbortCause } from "#shared/native/operations/key.cjs";
import { DEFAULT_MAX_OPERATION_MINUTES, Reuse } from "#shared/native/operations/types.ts";
import type { DetachedContext, DetachedOptions, OperationRecord } from "#shared/native/operations/types.ts";

import { createPort, operationsState } from "./store.ts";

function isAnything(_value: unknown): _value is unknown {
  return true;
}

const MS_PER_MINUTE = 60_000;

function viewOf(record: OperationRecord) {
  return {
    name: record.name,
    id: record.id,
    startedAt: record.startedAt,
    done: record.done,
    port: <Value>(guard: (value: unknown) => value is Value) =>
      createPort({
        source: record,
        guard
      }),
    cancel: () => record.controller.abort(AbortCause.USER)
  };
}

/**
 * Runs `task` as a named operation that outlives swaps. `reuse: "name"` returns the running operation of that name
 * instead of starting another.
 *
 * @example a stream consumer: `runDetached("upload", ({ signal, post }) => pipeline(source, sink, { signal }))`
 * @example a poller: `runDetached("poll", async ({ signal }) => { while (!signal.aborted) { await tick(signal); } })`
 */
export function runDetached<Result>(
  name: string,
  task: (context: DetachedContext) => Promise<Result>,
  { reuse, maxMinutes = DEFAULT_MAX_OPERATION_MINUTES, isResult }: DetachedOptions<Result> = {}
) {
  const { running, counter } = operationsState();
  const existing = running.get(name);
  const shouldReuse = reuse === Reuse.BY_NAME && existing !== undefined;
  if (shouldReuse) {
    // The first caller's result may be any type, so a second caller says which it accepts
    const reused = existing.done.then(value => {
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

  const controller = new AbortController();
  const record: OperationRecord = {
    id: counter.next++,
    name,
    startedAt: Date.now(),
    controller,
    done: Promise.resolve(),
    latest: {
      value: undefined,
      has: false
    },
    listeners: new Set()
  };
  const timer = setTimeout(() => controller.abort(AbortCause.MAX_HOLD), maxMinutes * MS_PER_MINUTE);
  timer.unref();
  const port = createPort({
    source: record,
    guard: isAnything
  });
  const done = Promise.resolve()
    .then(() =>
      task({
        signal: controller.signal,
        post: port.post
      })
    )
    .finally(() => {
      clearTimeout(timer);

      if (running.get(name) === record) {
        running.delete(name);
      }
    });
  record.done = done;
  running.set(name, record);
  return Object.assign(viewOf(record), {
    isReused: false,
    done
  });
}

/** What runs now, for new code to find: `operations.running("upload")?.done`, or its port. */
export const operations = {
  running(name: string) {
    const record = operationsState().running.get(name);
    return record && viewOf(record);
  },
  all: () => [...operationsState().running.values()].map(viewOf)
};
