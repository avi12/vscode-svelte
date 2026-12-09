// The running generation of each host entrypoint: activating, stopping and replacing it

import { invoke } from "../live/invocations.ts";
import { createGenerationClock } from "../relay/generation-clock.ts";
import { handOut } from "../swap/public-api.ts";
import { describeError } from "./log.ts";
import { createViewAdopter } from "./state/adopt-views.ts";
import { runEffects } from "./state/effects.ts";
import { ClockGeneration, Effect, GenerationEvent } from "./state/generation-step.ts";
import { createHandlers } from "./state/handlers.ts";
import { describeStillRunning, MILLISECONDS_PER_SECOND, ReportEvent } from "./state/operation-step.ts";
import { fail, ok, Reason } from "./state/result.ts";
import { advance, refusal, runSwitch } from "./state/shell.ts";
import { GenerationPhase } from "./state/states.ts";
import { reportProblems } from "./state/teardown.ts";

// Required at each use, so what runs after a signal is the version on disk
function lifecycle() {
  return lifecycleModule() as typeof import("../entrypoints/lifecycle.ts");
}
import type { HostEntrypoint } from "../entrypoints/discover.ts";
import type { Log } from "./log.ts";
import type { ExtensionContext } from "./state/generation-types.ts";

export type { ExtensionContext };
import type { LiveGenerations } from "./state/generation-types.ts";
import type { Running } from "./state/generation-types.ts";
import type { GenerationsState } from "./state/generation-types.ts";

function lifecycleModule(): typeof import("../entrypoints/lifecycle.ts") {
  return require("../entrypoints/lifecycle.ts");
}
export type { GenerationsState };
/**
 *
 */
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
  clock?: import("../relay/generation-clock.ts").GenerationClock;
  /** The relay's `fetch`. */
  fetchAs?: (tag: import("../relay/generation-clock.ts").Tag) => typeof fetch;
  /**
   * Where the extension's `exports` live, which VS Code
   * holds for its whole life.
   */
  exports?: import("../swap/public-api.ts").ApiSlot;
  /** The registry of in-flight operations. */
  operations?: import("./state/operation-step.ts").OperationsPort;
  /** Tells `dev` what a swap left running, and when it ends. */
  report?: (line: object) => void;
  state?: GenerationsState;
}) {
  const { running, reported } = state;
  // What an earlier version of the runtime started has no phase, and runs
  for (const entry of running.values()) {
    entry.phase ??= GenerationPhase.RUNNING;
  }

  /** Says what the running entrypoints need that the installed manifest does not hold. */
  function reportManifestProblems() {
    reportProblems({
      manifest: Object(context).extension?.packageJSON,
      definitions: [...running.values()].flatMap(({ definition }) => (definition === undefined ? [] : [definition])),
      reported,
      log
    });
  }

  /** The `exports` of what runs now; throws when they do not fit together. */
  function combine() {
    return lifecycle().publicApiOf(
      [...running].map(([name, { returned }]) => ({
        name,
        value: returned
      }))
    );
  }

  function publish(api: unknown) {
    slot.current = api;
    slot.isStale = true;
  }

  /** Entries stopped while an operation of theirs still runs, which owe a `deactivate`. */

  const lingering: Set<Running> = new Set();

  /**
   * Feeds the machine what happens to an operation after its generation stopped: settling and running out of time.
   */
  async function operate({
    entry,
    name,
    event
  }: {
    entry: Running;
    name: string;
    event: import("./state/generation-step.ts").GenerationEventData;
  }) {
    const ended = (entry.operations ?? []).find(({ id }) => id === event.operationId);
    if (ended) {
      report({
        event: event.type === GenerationEvent.OPERATION_EXPIRED ? ReportEvent.CUT_OFF : ReportEvent.SETTLED,
        name: ended.name,
        kind: ended.kind
      });
    }

    const effects = advance({
      entry,
      name,
      event
    });
    await runEffects({
      effects,
      handlers: handlersOf({
        entry,
        name
      }),
      log
    });

    if (entry.isDeactivateDeferred !== true && (entry.operations ?? []).length === 0) {
      lingering.delete(entry);
    }
  }

  /** Listens for an operation to end; the registry holds its bound, and says when that is what ended it. */
  function watchOperation({
    entry,
    name,
    operation
  }: {
    entry: Running;
    name: string;
    operation: import("./state/operation-step.ts").OperationInfo | undefined;
  }) {
    if (operation === undefined || operations === undefined) {
      return;
    }

    const { id } = operation;
    /** @param minutes - The bound it ran past, if that ended it */
    function ended(minutes?: number | undefined) {
      void operate({
        entry,
        name,
        event:
          minutes === undefined
            ? {
                type: GenerationEvent.OPERATION_SETTLED,
                operationId: id
              }
            : {
                type: GenerationEvent.OPERATION_EXPIRED,
                operationId: id,
                minutes
              }
      });
    }

    const stopListening = operations.onSettled(name, settled => {
      if (settled.id !== id) {
        return;
      }

      stopListening();
      ended(settled.cutOffMinutes);
    });
    // It may have settled between the look that found it and this, as the stop's earlier steps take turns
    const isGone = !operations.running(name).some(running => running.id === id);
    if (isGone) {
      stopListening();
      ended();
    }
  }

  const handlersOf = createHandlers({
    live,
    log,
    deactivate: definition => lifecycle().deactivateEntrypoint(definition),
    retire: ({ name }) => retire({ name }),
    publish: () => publish(combine()),
    reportManifest: reportManifestProblems,
    watch: watchOperation,
    close: operation => (operation === undefined ? undefined : operations?.end?.(operation))
  });

  /**
   * Tells the machine which operations of the generation are open, so its stop knows what to leave alive.
   * @returns The effects that watch them
   */
  function adoptOperations({
    entry,
    name
  }: {
    entry: Running;
    name: string;
  }): import("./state/generation-step.ts").EffectData[] {
    // One an earlier stop left running is that generation's to wait for, not this one's too
    const held = new Set([...lingering].flatMap(({ operations: open = [] }) => open.map(({ id }) => id)));
    return (operations?.running(name) ?? [])
      .filter(({ id, generation }) => generation <= entry.generation && !held.has(id))
      .flatMap(({ id, name: label, kind, origin, startedAt }) =>
        advance({
          entry,
          name,
          event: {
            type: GenerationEvent.OPERATION_OPEN,
            operation: {
              id,
              name: label,
              kind,
              origin,
              startedAt
            }
          }
        })
      );
  }

  /**
   * Tears a generation down, whichever way it was asked for, and retires it.
   * @returns A failure when `deactivate` threw,
   * which is cleaned up after all, or when the move was refused
   */
  async function teardown({
    entry,
    name,
    event
  }: {
    entry: Running;
    name: string;
    event: import("./state/generation-step.ts").GenerationEventData;
  }): Promise<import("./state/result.ts").Result<{ generation: number }>> {
    const isAdopting = event.type === GenerationEvent.STOP && event.isForced !== true;
    const opened = isAdopting
      ? adoptOperations({
          entry,
          name
        })
      : [];
    const effects = [
      ...opened,
      ...advance({
        entry,
        name,
        event
      })
    ];
    if (entry.isDeactivateDeferred === true) {
      lingering.add(entry);
    }

    const refused = refusal(effects);
    if (refused) {
      return refused;
    }

    running.delete(name);
    const outcomes = await runEffects({
      effects,
      handlers: handlersOf({
        entry,
        name
      }),
      log
    });
    advance({
      entry,
      name,
      event: {
        type: GenerationEvent.TORN_DOWN
      }
    });
    operations?.swapped?.({
      scope: name,
      generation: entry.generation,
      next: entry.generation + 1
    });
    const still = entry.operations ?? [];
    const isLeavingOperations = event.type === GenerationEvent.STOP && event.isForced !== true && still.length > 0;
    if (isLeavingOperations) {
      const now = Date.now();
      report({
        event: ReportEvent.SWAPPED,
        operations: still.map(({ name: label, kind, origin, startedAt }) => ({
          name: label,
          kind,
          origin,
          seconds: Math.max(0, Math.round((now - startedAt) / MILLISECONDS_PER_SECOND))
        }))
      });
    }

    const threw = outcomes.find(({ effect, result }) => effect.type === Effect.DEACTIVATE && !result.ok);
    if (threw && !threw.result.ok) {
      return fail({
        kind: Reason.DEACTIVATE_FAILED,
        cause: threw.result.error.cause
      });
    }

    return ok({ generation: entry.generation });
  }

  /**
   * Stops an entrypoint: `deactivate`, then its subscriptions newest first, then what it registered.
   * @returns A failure when `deactivate` threw,
   * which is cleaned up after all, or when nothing ran
   */
  async function stop({
    name,
    isForced = false
  }: {
    name: string;
    isForced?: boolean;
  }): Promise<import("./state/result.ts").Result<{ generation: number }>> {
    const stopping = running.get(name);
    if (!stopping) {
      return fail({
        kind: Reason.NOT_RUNNING,
        message: `${name} is not running`
      });
    }

    return teardown({
      entry: stopping,
      name,
      event: {
        type: GenerationEvent.STOP,
        isForced
      }
    });
  }

  /**
   * @returns Whether it activated; a partial
   * activation is cleaned up
   */
  async function activate({
    entrypoint: { name, file },
    exported,
    failure,
    generation
  }: {
    entrypoint: HostEntrypoint;
    exported: unknown;
    /** What to log if it throws. */
    failure: string;
    /** Tags what its code asks of the web. */
    generation: number;
  }): Promise<import("./state/result.ts").Result<{ generation: number }>> {
    const next: Running = {
      file,
      generation,
      exported,
      definition: undefined,
      subscriptions: [],
      returned: undefined,
      phase: undefined
    };
    advance({
      entry: next,
      name,
      event: {
        type: GenerationEvent.START
      }
    });
    running.set(name, next);
    try {
      const definition = lifecycle().definitionOf({
        name,
        exported
      });
      next.definition = definition;
      function register() {
        return lifecycle().activateEntrypoint({
          vscode: live.api,
          definition,
          fetchAs,
          context: live.wrapContext({
            context,
            subscriptions: next.subscriptions
          }) as import("vscode").ExtensionContext
        });
      }
      const returned = await live.runInScope({
        scope: name,
        task: () =>
          clock.run({
            tag: {
              scope: name,
              generation
            },
            // The activation is an invocation, so what it starts while pending is tied to it
            task: () =>
              invoke({
                label: `activate ${name}`,
                scope: name,
                isActivation: true,
                task: register
              })
          })
      });
      next.returned = returned;
      const effects = advance({
        entry: next,
        name,
        event: {
          type: GenerationEvent.ACTIVATED
        }
      });
      const outcomes = await runEffects({
        effects,
        handlers: handlersOf({
          entry: next,
          name
        }),
        log
      });
      const broken = outcomes.find(({ result }) => !result.ok);
      if (broken && !broken.result.ok) {
        throw broken.result.error.cause;
      }

      return ok({ generation });
    } catch (error) {
      await teardown({
        entry: next,
        name,
        event: {
          type: GenerationEvent.ACTIVATE_FAILED,
          message: `${failure}\n${describeError(error)}`
        }
      });
      return fail({
        kind: Reason.ACTIVATE_FAILED,
        cause: error
      });
    }
  }

  /** Swaps out an entrypoint's code: what it aborts from now on is left for the next generation to take over. */
  function retire({
    name,
    generation = clock.next()
  }: {
    name: string;
    /** The one that comes next. */
    generation?: number;
  }) {
    clock.retire({
      scope: name,
      generation
    });
  }

  /**
   * Replaces an entrypoint's running generation; if the next one fails to activate, the previous one comes back.
   * The decisions are `stepSwitch`'s; this runs what it asks for and answers it with what happened.
   * @returns The next one running now; else why it
   * did not, with whether the previous one runs again
   */
  async function switchTo({
    entrypoint,
    exported,
    generation = clock.next()
  }: {
    entrypoint: HostEntrypoint;
    exported: unknown;
    generation?: number;
  }): Promise<import("./state/result.ts").Result<{ generation: number }>> {
    const { name } = entrypoint;
    const previous = running.get(name);
    let again = generation;
    const switched = await runSwitch({
      name,
      hasPrevious: previous !== undefined,
      log,
      handlers: {
        [Effect.BEGIN_SWAP]: () => live.beginSwap?.(),
        [Effect.RETIRE_CLOCK]({ generation: which }) {
          again = which === ClockGeneration.FRESH ? clock.next() : generation;
          retire({
            name,
            generation: again
          });
        },
        [Effect.STOP_ENTRY]: () => stop({ name }),
        [Effect.ACTIVATE_NEXT]: () =>
          activate({
            entrypoint,
            exported,
            generation,
            failure: `activate() of ${name} threw; keeping the previous version`
          }),
        [Effect.ACTIVATE_PREVIOUS]: () =>
          activate({
            generation: again,
            entrypoint: {
              name,
              file: previous?.file ?? entrypoint.file
            },
            exported: previous?.exported,
            failure: `The previous version of ${name} threw while activating again`
          }),
        [Effect.PUBLISH]: () => publish(combine())
      }
    });
    if (!switched.ok) {
      return switched;
    }

    const { isActivated, isRestored, failure } = switched.value;
    if (isActivated) {
      return ok({ generation });
    }

    return fail({
      kind: Reason.ACTIVATE_FAILED,
      cause: failure?.cause,
      ...(failure?.message === undefined ? {} : { message: failure.message }),
      isRestored: isRestored ?? false
    });
  }

  const adoptViews = createViewAdopter({
    slot,
    context,
    live,
    log
  });

  /** @returns A failure names what threw */
  async function stopAll(): Promise<import("./state/result.ts").Result<{ stopped: string[] }>> {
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

      publish(combine());
      return stopped;
    },
    /** What the loader's `activate` returns, once the entrypoints started. */
    handOut: () =>
      handOut({
        slot,
        context,
        extensions: live.extensions,
        log
      }),
    stopAll,
    adoptViews,
    names: () => [...running.keys()],
    /** @returns The swap's line about operations that outlive their old module */
    describeLingering: (): string | undefined =>
      describeStillRunning({
        operations: [...lingering].flatMap(({ operations: open = [] }) => open),
        now: Date.now()
      }),
    fileOf: (name: string) => running.get(name)?.file
  };
}
