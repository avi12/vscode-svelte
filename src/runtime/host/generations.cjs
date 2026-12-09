// @ts-check
// The running generation of each host entrypoint: activating, stopping and replacing it
"use strict";
const { createGenerationClock } = require("../relay/generation-clock.cjs");
const { handOut, refreshMarkdown } = require("../swap/public-api.cjs");
const { describeError, logDisposeErrors } = require("./log.cjs");
const { fail, ok, Reason } = require("./state/result.cjs");
const { advancePhase, GenerationPhase } = require("./state/states.cjs");
const { disposeSubscriptions, reportProblems } = require("./state/teardown.cjs");

/**
 * What the loader uses of VS Code's extension context; an entrypoint gets the whole context VS Code passed.
 * @typedef {Pick<import("vscode").ExtensionContext, "subscriptions"> & { workspaceState?: import("vscode").Memento }} ExtensionContext
 */
/** @typedef {import("../../entrypoint/define.ts").Entrypoint} Entrypoint */
// Required at each use, so what runs after a signal is the version on disk
function lifecycle() {
  return /** @type {typeof import("../entrypoints/lifecycle.cjs")} */ (require("../entrypoints/lifecycle.cjs"));
}
/** @typedef {import("./log.cjs").Log} Log */
/** @typedef {import("../entrypoints/discover.cjs").HostEntrypoint} HostEntrypoint */
/**
 * What a generation needs of the live API.
 * @typedef {object} LiveGenerations
 * @property {any} api The live `vscode` module.
 * @property {any} [extensions] VS Code's own `extensions`.
 * @property {(parts: { context: ExtensionContext, subscriptions: ExtensionContext["subscriptions"] }) => ExtensionContext} wrapContext The context with its event subscriptions tracked, and its own `subscriptions`.
 * @property {<T>(parts: { scope: string, task: () => T }) => T} runInScope Runs `task`, attributing what it registers to the entrypoint `scope`.
 * @property {(scope: string) => unknown[]} disposeGeneration Disposes what the entrypoint registered; returns what that threw.
 * @property {() => void} [beginSwap] A running generation is about to give way to the next.
 * @property {Pick<import("../live/handles/registry.cjs").Handles, "release" | "releaseFile">} [handles] Ends what no
 *   `subscriptions` holds.
 * @property {() => Promise<unknown[]>} adoptViews Moves the open views and editors to the new providers; returns the failures.
 */
/**
 * One running entrypoint.
 * @typedef {object} Running
 * @property {string} file Its entry module.
 * @property {number} generation Which one it is.
 * @property {unknown} exported Its module's exports.
 * @property {Entrypoint | undefined} definition What it exports by default, once validated.
 * @property {ExtensionContext["subscriptions"]} subscriptions Its own `context.subscriptions`.
 * @property {import("./state/states.cjs").Phase | undefined} [phase] Where it is in its life; one an earlier version of the runtime
 *   started is given `running` when taken over.
 * @property {unknown} returned What its `activate` returned.
 */

/**
 * What a later session's generations take over.
 * @typedef {object} GenerationsState
 * @property {Map<string, Running>} running The entrypoints, by name.
 * @property {Set<string>} reported What was said about the manifest already, so an unchanged problem is said once.
 */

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
 * @param {GenerationsState} [parts.state]
 */
function createGenerations({
  context,
  live,
  log,
  clock = createGenerationClock(),
  fetchAs,
  exports: slot = {},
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

  /**
   * Stops an entrypoint: `deactivate`, then its subscriptions newest first, then what it registered.
   * @param {string} name
   * @returns {Promise<import("./state/result.cjs").Result<{ generation: number }>>} A failure when `deactivate` threw,
   *   which is cleaned up after all, or when nothing ran
   */
  async function stop(name) {
    const stopping = running.get(name);
    if (!stopping) {
      return fail({
        kind: Reason.NOT_RUNNING,
        message: `${name} is not running`
      });
    }

    advancePhase({
      entry: stopping,
      to: GenerationPhase.STOPPING
    });
    running.delete(name);
    /** @type {unknown} */
    let thrown;
    try {
      await live.runInScope({
        scope: name,
        task: () => lifecycle().deactivateEntrypoint(stopping.definition)
      });
    } catch (error) {
      thrown = error;
      log(`deactivate() of ${name} threw; cleaning up anyway\n${describeError(error)}`);
    } finally {
      disposeSubscriptions({
        subscriptions: stopping.subscriptions,
        log
      });
      logDisposeErrors({
        errors: live.disposeGeneration(name),
        log
      });
      live.handles?.release({
        scope: name,
        generation: stopping.generation
      });
      advancePhase({
        entry: stopping,
        to: GenerationPhase.RETIRED
      });
    }

    if (thrown !== undefined) {
      return fail({
        kind: Reason.DEACTIVATE_FAILED,
        cause: thrown
      });
    }

    return ok({ generation: stopping.generation });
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
    advancePhase({
      entry: next,
      to: GenerationPhase.STARTING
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
      advancePhase({
        entry: next,
        to: GenerationPhase.RUNNING
      });
      publish(combine());
      reportManifestProblems();
      return ok({ generation });
    } catch (error) {
      log(`${failure}\n${describeError(error)}`);
      retire({ name });
      await stop(name);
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
   * @param {{ entrypoint: HostEntrypoint, exported: unknown, generation?: number }} parts
   * @returns {Promise<import("./state/result.cjs").Result<{ generation: number }>>} The next one running now; else why it
   *   did not, with whether the previous one runs again
   */
  async function switchTo({ entrypoint, exported, generation = clock.next() }) {
    const { name } = entrypoint;
    const previous = running.get(name);
    if (previous) {
      live.beginSwap?.();
    }

    retire({
      name,
      generation
    });
    await stop(name);
    const activated = await activate({
      entrypoint,
      exported,
      generation,
      failure: `activate() of ${name} threw; keeping the previous version`
    });
    if (activated.ok) {
      return activated;
    }

    let isRestored = false;
    if (previous) {
      const again = clock.next();
      retire({
        name,
        generation: again
      });
      const restored = await activate({
        generation: again,
        entrypoint: {
          name,
          file: previous.file
        },
        exported: previous.exported,
        failure: `The previous version of ${name} threw while activating again`
      });
      isRestored = restored.ok;

      if (!isRestored) {
        publish(combine());
      }
    }

    return fail({
      kind: Reason.ACTIVATE_FAILED,
      cause: activated.error.cause,
      message: activated.error.message,
      isRestored
    });
  }

  /** After a swap: what was built from the previous `exports` is built anew. */
  async function adoptViews() {
    refreshMarkdown({
      slot,
      context,
      vscode: live.api,
      extensions: live.extensions,
      log
    });
    const errors = await live.adoptViews();
    for (const error of errors) {
      log(`An open view or editor failed to move to the new version\n${describeError(error)}`);
    }
  }

  /** @returns {Promise<import("./state/result.cjs").Result<{ stopped: string[] }>>} A failure names what threw */
  async function stopAll() {
    const names = [...running.keys()].reverse();
    /** @type {string[]} */
    const threw = [];
    for (const name of names) {
      const stopped = await stop(name);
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
      const stopped = await stop(name);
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
    /** @param {string} name */
    fileOf: name => running.get(name)?.file
  };
}

module.exports = { createGenerations };
