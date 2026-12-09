// What each effect of a generation's life does against VS Code: the one place the effects meet the live API

import { logDisposeErrors } from "../log.ts";
import { Effect } from "./generation-step.ts";
import { disposeSubscriptions } from "./teardown.ts";

/** @returns The handlers for one entrypoint */
export function createHandlers({
  live,
  log,
  deactivate,
  retire,
  publish,
  reportManifest,
  watch,
  close
}: {
  live: import("./generation-types.ts").LiveGenerations;
  log: import("../log.ts").Log;
  /** Runs `deactivate`. */
  deactivate: (definition: import("./generation-types.ts").Running["definition"]) => unknown;
  /** Hands what the entrypoint aborts to the next generation. */
  retire: (parts: { name: string }) => void;
  /** Publishes the combined `exports` of what runs. */
  publish: () => void;
  /** Says what the manifest lacks. */
  reportManifest: () => void;
  /** Listens for the operation to settle, and for its bound to run out. */
  watch?: (parts: {
    entry: import("./generation-types.ts").Running;
    name: string;
    operation: import("./operation-step.ts").OperationInfo | undefined;
  }) => void;
  /** Ends a settled operation's registry entry. */
  close?: (operation: import("./operation-step.ts").OperationInfo | undefined) => void;
}): (parts: { entry: import("./generation-types.ts").Running; name: string }) => import("./shell.ts").Handlers {
  return ({ entry, name }) => ({
    [Effect.DEACTIVATE]: () =>
      live.runInScope({
        scope: name,
        task: () => deactivate(entry.definition)
      }),
    [Effect.DISPOSE_SUBSCRIPTIONS]: () =>
      disposeSubscriptions({
        subscriptions: entry.subscriptions,
        log
      }),
    [Effect.DISPOSE_REGISTRATIONS]: () =>
      logDisposeErrors({
        errors: live.disposeGeneration(name),
        log
      }),
    [Effect.RELEASE_HANDLES]: () =>
      live.handles?.release({
        scope: name,
        generation: entry.generation
      }),
    [Effect.OPERATION_OPEN]: ({ operation }) =>
      watch?.({
        entry,
        name,
        operation
      }),
    [Effect.OPERATION_CLOSE]: ({ operation }) => close?.(operation),
    [Effect.DEFER_DEACTIVATE]: () =>
      live.runInScope({
        scope: name,
        task: () => deactivate(entry.definition)
      }),
    [Effect.LOG]: ({ message }) => log(String(message)),
    [Effect.RETIRE_CLOCK]: () => retire({ name }),
    [Effect.PUBLISH]: () => publish(),
    [Effect.REPORT_MANIFEST]: () => reportManifest()
  });
}
