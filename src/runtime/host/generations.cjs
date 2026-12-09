// @ts-check
// The running generation of each host entrypoint: activating, stopping and replacing it
"use strict";
const { createGenerationClock } = require("../relay/generation-clock.cjs");
const { handOut } = require("../swap/public-api.cjs");
const { describeError } = require("./log.cjs");
const { fail, ok, Reason } = require("./state/result.cjs");
const { createViewAdopter } = require("./state/adopt-views.cjs");
const { runEffects } = require("./state/effects.cjs");
const { ClockGeneration, Effect, GenerationEvent } = require("./state/generation-step.cjs");
const { createHandlers } = require("./state/handlers.cjs");
const { advance, refusal, runSwitch } = require("./state/shell.cjs");
const { GenerationPhase } = require("./state/states.cjs");
const { reportProblems } = require("./state/teardown.cjs");
const {
  DEFAULT_MAX_OPERATION_MINUTES,
  MILLISECONDS_PER_SECOND,
  SECONDS_PER_MINUTE,
  describeStillRunning
} = require("./state/operation-step.cjs");

/** @typedef {import("../../entrypoint/define.ts").Entrypoint} Entrypoint */
// Required at each use, so what runs after a signal is the version on disk
function lifecycle() {
  return /** @type {typeof import("../entrypoints/lifecycle.cjs")} */ (require("../entrypoints/lifecycle.cjs"));
}
/** @typedef {import("./log.cjs").Log} Log */
/** @typedef {import("../entrypoints/discover.cjs").HostEntrypoint} HostEntrypoint */
/** @typedef {import("./state/generation-types.cjs").ExtensionContext} ExtensionContext */
/** @typedef {import("./state/generation-types.cjs").LiveGenerations} LiveGenerations */
/** @typedef {import("./state/generation-types.cjs").Running} Running */
/** @typedef {import("./state/generation-types.cjs").GenerationsState} GenerationsState */
/** @typedef {ReturnType<typeof createGenerations>} Generations */

/**
 * Runs one generation of each entrypoint against the extension's context, in VS Code's order.
 * @param {object} parts
 * @param {ExtensionContext} parts.context
 * @param {LiveGenerations} parts.live
 * @param {Log} parts.log
 * @param {import("../relay/generation-clock.cjs").GenerationClock} [parts.clock]
 * @param {(tag: import("../relay/generation-clock.cjs").Tag) => typeof fetch} [parts.fetchAs] The relay's `fetch`.
 * @param {import("../swap/public-api.cjs").ApiSlot} [parts.exports] Where the extension's `exports` live, which VS Code
 *   holds for its whole life.
 * @param {import("./state/operation-step.cjs").OperationsPort} [parts.operations] The registry of in-flight operations.
 * @param {number} [parts.maxOperationMinutes] How long an operation may outlive its generation before it is cut off.
 * @param {GenerationsState} [parts.state]
 */
function createGenerations({
  context,
  live,
  log,
  clock = createGenerationClock(),
  fetchAs,
  exports: slot = {},
  operations,
  maxOperationMinutes = DEFAULT_MAX_OPERATION_MINUTES,
  state = {
    running: new Map(),
    reported: new Set()
  }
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

  /** @param {unknown} api */
  function publish(api) {
    slot.current = api;
    slot.isStale = true;
  }

  /** Entries stopped while an operation of theirs still runs, which owe a `deactivate`. */
  /** @type {Set<Running>} */
  const lingering = new Set();

  /**
   * Feeds the machine what happens to an operation after its generation stopped: settling and running out of time.
   * @param {{ entry: Running, name: string, event: import("./state/generation-step.cjs").GenerationEventData }} parts
   */
  async function operate({ entry, name, event }) {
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

  /** @param {{ entry: Running, name: string, operation: import("./state/operation-step.cjs").OperationInfo | undefined }} parts */
  function watchOperation({ entry, name, operation }) {
    {
      if (operation === undefined || operations === undefined) {
        return;
      }

      const { id } = operation;
      const stopListening = operations.onSettled(name, settled => {
        if (settled.id !== id) {
          return;
        }

        finish();
        void operate({
          entry,
          name,
          event: {
            type: GenerationEvent.OPERATION_SETTLED,
            operationId: id
          }
        });
      });
      const timer = setTimeout(
        () => {
          finish();
          void operate({
            entry,
            name,
            event: {
              type: GenerationEvent.OPERATION_EXPIRED,
              operationId: id,
              minutes: maxOperationMinutes
            }
          });
        },
        maxOperationMinutes * SECONDS_PER_MINUTE * MILLISECONDS_PER_SECOND
      );
      timer.unref?.();
      function finish() {
        stopListening();
        clearTimeout(timer);
      }
    }
  }

  /** @param {{ name: string, operation: import("./state/operation-step.cjs").OperationInfo | undefined, minutes: number | undefined }} parts */
  function abortOperation({ name, operation, minutes }) {
    const view = operations?.running(name).find(({ id }) => id === operation?.id);
    if (view !== undefined) {
      operations?.abort(view, `Cut off after ${minutes ?? maxOperationMinutes} minutes`);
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
    abort: abortOperation
  });

  /**
   * Tells the machine which operations of the generation are open, so its stop knows what to leave alive.
   * @param {{ entry: Running, name: string }} parts
   * @returns {import("./state/generation-step.cjs").EffectData[]} The effects that watch them
   */
  function adoptOperations({ entry, name }) {
    return (operations?.running(name) ?? [])
      .filter(({ generation }) => generation <= entry.generation)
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
   * @param {object} parts
   * @param {Running} parts.entry
   * @param {string} parts.name
   * @param {import("./state/generation-step.cjs").GenerationEventData} parts.event
   * @returns {Promise<import("./state/result.cjs").Result<{ generation: number }>>} A failure when `deactivate` threw,
   *   which is cleaned up after all, or when the move was refused
   */
  async function teardown({ entry, name, event }) {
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
   * @param {string} name
   * @returns {Promise<import("./state/result.cjs").Result<{ generation: number }>>} A failure when `deactivate` threw,
   *   which is cleaned up after all, or when nothing ran
   */
  async function stop({ name, isForced = false }) {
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
   * @param {object} parts
   * @param {HostEntrypoint} parts.entrypoint
   * @param {unknown} parts.exported
   * @param {string} parts.failure What to log if it throws.
   * @param {number} parts.generation Tags what its code asks of the web.
   * @returns {Promise<import("./state/result.cjs").Result<{ generation: number }>>} Whether it activated; a partial
   *   activation is cleaned up
   */
  async function activate({ entrypoint: { name, file }, exported, failure, generation }) {
    /** @type {Running} */
    const next = {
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
          context: /** @type {import("vscode").ExtensionContext} */ (
            live.wrapContext({
              context,
              subscriptions: next.subscriptions
            })
          )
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
            task: register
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

  /**
   * Swaps out an entrypoint's code: what it aborts from now on is left for the next generation to take over.
   * @param {object} parts
   * @param {string} parts.name
   * @param {number} [parts.generation] The one that comes next.
   */
  function retire({ name, generation = clock.next() }) {
    clock.retire({
      scope: name,
      generation
    });
  }

  /**
   * Replaces an entrypoint's running generation; if the next one fails to activate, the previous one comes back.
   * The decisions are `stepSwitch`'s; this runs what it asks for and answers it with what happened.
   * @param {{ entrypoint: HostEntrypoint, exported: unknown, generation?: number }} parts
   * @returns {Promise<import("./state/result.cjs").Result<{ generation: number }>>} The next one running now; else why it
   *   did not, with whether the previous one runs again
   */
  async function switchTo({ entrypoint, exported, generation = clock.next() }) {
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

  /** @returns {Promise<import("./state/result.cjs").Result<{ stopped: string[] }>>} A failure names what threw */
  async function stopAll() {
    const names = [...running.keys()].reverse();
    /** @type {string[]} */
    const threw = [];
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
    /** @param {string} name */
    async stop(name) {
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
    /** @returns {string | undefined} The swap's line about operations that outlive their old module */
    describeLingering: () =>
      describeStillRunning({
        operations: [...lingering].flatMap(({ operations: open = [] }) => open),
        now: Date.now()
      }),
    /** @param {string} name */
    fileOf: name => running.get(name)?.file
  };
}

module.exports = { createGenerations };
