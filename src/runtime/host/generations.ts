// The running generation of each host entrypoint: activating, stopping and replacing it

import { createViewAdopter } from "#runtime/host/state/generation/adopt-views.ts";
import { createHandlers } from "#runtime/host/state/generation/handlers.ts";
import { describeStillRunning } from "#runtime/host/state/generation/operation-step.ts";
import type { OperationsPort } from "#runtime/host/state/generation/operation-step.ts";
import type {
  ExtensionContext,
  GenerationsState,
  LiveGenerations,
  Running
} from "#runtime/host/state/generation/types.ts";
import { fail, ok, Reason } from "#runtime/host/state/result.ts";
import { createGenerationClock } from "#runtime/relay/generation-clock.ts";
import type { GenerationClock, Tag } from "#runtime/relay/generation-clock.ts";
import { handOut } from "#runtime/swap/public-api.ts";
import type { ApiSlot } from "#runtime/swap/public-api.ts";

import { createActivation } from "./generations/activation.ts";
import { createOperationWatch } from "./generations/operations.ts";
import { createPublishing } from "./generations/publishing.ts";
import { lifecycle, retire } from "./generations/scope.ts";
import type { GenerationsScope } from "./generations/scope.ts";
import { createStopping } from "./generations/stopping.ts";
import { createSwitching } from "./generations/switching.ts";
import type { Log } from "./log.ts";
import { GenerationPhase } from "./state/states.ts";

export type { ExtensionContext, GenerationsState };

/** What `createGenerations` answers. */
export type Generations = ReturnType<typeof createGenerations>;

/** Runs one generation of each entrypoint against the extension's context, in VS Code's order. */
export function createGenerations({
  context,
  live,
  log,
  clock = createGenerationClock(),
  fetchAs,
  exports: slot = {},
  operations,
  report = () => undefined,
  state = {
    running: new Map(),
    reported: new Set()
  }
}: {
  context: ExtensionContext;
  live: LiveGenerations;
  log: Log;
  clock?: GenerationClock;
  /** The relay's `fetch`. */
  fetchAs?: (tag: Tag) => typeof fetch;
  /** Where the extension's `exports` live, which VS Code holds for its whole life. */
  exports?: ApiSlot;
  /** The registry of in-flight operations. */
  operations?: OperationsPort;
  /** Tells `dev` what a swap left running, and when it ends. */
  report?: (line: object) => void;
  state?: GenerationsState;
}) {
  const scope: GenerationsScope = {
    context,
    live,
    log,
    clock,
    fetchAs,
    slot,
    operations,
    report,
    running: state.running,
    reported: state.reported,
    lingering: new Set()
  };
  const { running, lingering } = scope;
  // What an earlier version of the runtime started has no phase, and runs
  for (const entry of running.values()) {
    entry.phase ??= GenerationPhase.RUNNING;
  }

  const { publish, reportManifest } = createPublishing(scope);
  /** The handlers of one entrypoint, made below, as they and the operations' watch call each other. */
  function handlersOf(parts: { entry: Running; name: string }) {
    return createEntryHandlers(parts);
  }

  const { watchOperation, adoptOperations } = createOperationWatch({
    scope,
    handlersOf
  });
  const createEntryHandlers = createHandlers({
    live,
    log,
    deactivate: definition => lifecycle().deactivateEntrypoint(definition),
    retire: ({ name }) =>
      retire({
        clock,
        name
      }),
    publish,
    reportManifest,
    watch: watchOperation,
    close: operation => (operation === undefined ? undefined : operations?.end?.(operation))
  });
  const { teardown, stop } = createStopping({
    scope,
    handlersOf,
    adoptOperations
  });
  const switchTo = createSwitching({
    scope,
    activate: createActivation({
      scope,
      handlersOf,
      teardown
    }),
    stop,
    publish
  });
  const adoptViews = createViewAdopter({
    slot,
    context,
    live,
    log
  });

  /**
   * Stops every entrypoint, newest first.
   * @returns A failure names what threw
   */
  async function stopAll() {
    const names = [...running.keys()].reverse();

    const threw: string[] = [];
    for (const name of names) {
      const stopped = await stop({
        name,
        isForced: true
      });
      if (!stopped.ok) {
        threw.push(name);
      }
    }

    if (threw.length > 0) {
      return fail({
        kind: Reason.STOP_FAILED,
        message: `${threw.join(", ")} did not stop cleanly`
      });
    }

    return ok({ stopped: names });
  }

  return {
    switchTo,
    async stop(name: string) {
      const file = running.get(name)?.file;
      const stopped = await stop({ name });
      if (file !== undefined) {
        live.handles?.releaseFile(file);
      }

      publish();
      return stopped;
    },
    /** What the loader's `activate` returns, once the entrypoints started. */
    handOut: <Api = unknown>() =>
      handOut<Api>({
        slot,
        context,
        extensions: live.extensions,
        log
      }),
    stopAll,
    adoptViews,
    names: () => [...running.keys()],
    /**
     * The line about operations that outlive their old module.
     * @returns The swap's line about operations that outlive their old module
     */
    describeLingering: () =>
      describeStillRunning({
        operations: [...lingering].flatMap(({ operations: open = [] }) => open),
        now: Date.now()
      }),
    fileOf: (name: string) => running.get(name)?.file
  };
}
