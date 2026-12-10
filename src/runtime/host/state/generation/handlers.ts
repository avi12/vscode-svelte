// What each effect of a generation's life does against VS Code: the one place the effects meet the live API

import { logDisposeErrors } from "#runtime/host/log.ts";
import type { Log } from "#runtime/host/log.ts";

import { Effect } from "./names.ts";
import type { OperationInfo } from "./operation-step.ts";
import type { Handlers } from "./shell.ts";
import { disposeSubscriptions } from "./teardown.ts";
import type { LiveGenerations, Running } from "./types.ts";

/**
 * Makes the effect handlers of each entrypoint.
 * @returns The handlers for one entrypoint
 */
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
  live: LiveGenerations;
  log: Log;
  /** Runs `deactivate`. */
  deactivate: (definition: Running["definition"]) => unknown;
  /** Hands what the entrypoint aborts to the next generation. */
  retire: (parts: { name: string }) => void;
  /** Publishes the combined `exports` of what runs. */
  publish: () => void;
  /** Says what the manifest lacks. */
  reportManifest: () => void;
  /** Listens for the operation to settle, and for its bound to run out. */
  watch?: (parts: { entry: Running; name: string; operation: OperationInfo | undefined }) => void;
  /** Ends a settled operation's registry entry. */
  close?: (operation: OperationInfo | undefined) => void;
}) {
  return ({ entry, name }: { entry: Running; name: string }) => {
    const handlers: Handlers = {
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
    };
    return handlers;
  };
}
