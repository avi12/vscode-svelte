// @ts-check
// One run of the runtime's code over the core that outlives it: serves the host modules through `vscode-hot`, and on
// every edit re-evaluates only the edited modules and their importers, then switches the running generation in place
"use strict";
// First, so a broken module fails this load, while the running session is untouched
const graph = require("./guard/graph.cjs").loadGraph();
const { stripVTControlCharacters } = require("node:util");
const { followCompanions } = require("../companions/follow.cjs");
const { VSCODE_SPECIFIER } = require("../native/options.cjs");
const { createRelay } = require("../relay/relay.cjs");
const { isImageFile } = require("../live/kept/views/icon-files.cjs");
const { hookRequire } = require("../require-hook.cjs");
const { takeOver } = require("../swap/handover.cjs");
const { bindCore, createCore } = require("./core.cjs");
const { createGenerations } = require("./generations.cjs");
const { recording, sweep } = require("./guard/ledger.cjs");
const { guardStart } = require("./guard/start.cjs");
const { checkTakeover, runSteps } = require("./guard/steps.cjs");
const { addPending, loaderLine, replacement, settlePending } = require("./guard/takeover.cjs");
const { describeError, logDisposeErrors } = require("./log.cjs");
const { createOwnerLookup } = require("./module-graph.cjs");
const { PlanKind, planSwap, restartOf, RestartScope } = require("./changes/plan.cjs");
const { createOperationsPort } = require("../live/operations.cjs");
const { createReporter, listenForSignals, REPORT_FILE } = require("./signal/signals.cjs");
const { failedNames } = require("./state/states.cjs");
const { createSwapper } = require("./swapper.cjs");

/** @typedef {import("./state/session-types.cjs").Core} Core */
/** @typedef {import("./state/session-types.cjs").Change} Change */
/** @typedef {import("./state/session-types.cjs").Startup} Startup */
/** @typedef {import("./state/session-types.cjs").Session} Session */

/**
 * @param {Startup & import("./guard/start.cjs").Guarded} startup
 * @returns {Promise<Session>}
 */
async function startSession({ options, context, exports, replace, handed: released, isTakeover, ledger, failure }) {
  // Required from here, not from the host modules: VS Code answers by the requiring file's path, and this one
  // is inside the extension
  const vscode = recording({
    ledger,
    vscode: require("vscode")
  });
  const handed = await takeOver(released);
  if (!handed) {
    await sweep({
      ledger,
      log: error => console.error(error)
    });
    // What was swept ran with its own modules
    graph.adopt();
  }

  const core = handed ?? createCore(vscode);
  const { output, ports } = core;
  const { l10n, live, clock } = bindCore({
    core,
    vscode,
    context: /** @type {import("vscode").ExtensionContext} */ (context),
    options
  });
  /** @param {string} message */
  function log(message) {
    const text = stripVTControlCharacters(message);
    if (text.includes("\n")) {
      failure.last = text.split("\n", 2).join(" ");
    }

    output.appendLine(text);
  }
  ports.log = log;
  function discover() {
    // Gated here, so a workspace the extension does not support stops what runs as a removed file would
    if (companions.isBlocked()) {
      return [];
    }

    // Required here, so it is the version on disk after a change
    const discovery = require("../entrypoints/discover.cjs");
    return discovery.discoverEntrypoints({
      root: options.root,
      folder: options.entrypointsFolder,
      pageEntry: options.pageEntry,
      host: discovery.HostTarget.NODE
    }).hosts;
  }
  const unhookRequire = hookRequire({
    root: options.root,
    specifier: VSCODE_SPECIFIER,
    api: live.api
  });
  // Outside the module runner, so it and the requests it holds outlive every swap and every new runner
  core.relay ??= createRelay({
    binary: () => options.relayBinary,
    packageFolder: options.packageFolder,
    log: message => ports.log(message),
    clock,
    currentScope: live.currentScope,
    httpSettings: () => vscode.workspace?.getConfiguration?.("http")
  });
  /** @type {((views: string[]) => void) | undefined} */
  let refresh;
  /** @type {(() => void) | undefined} */
  let restartAll;
  const companions = followCompanions({
    vscode,
    context: /** @type {import("vscode").ExtensionContext} */ (context),
    visibleViews: live.visibleViews,
    log,
    onAdded: views => refresh?.(views),
    onDependencies: () => restartAll?.(),
    async release(successor) {
      await generations.stopAll();
      const { errors, openPages } = live.releaseRegistrations();
      logDisposeErrors({
        errors,
        log
      });

      if (openPages > 0) {
        log(`The open pages stay as they are; reload the window to run them as ${successor}`);
      }
    }
  });
  const generations = createGenerations({
    context,
    live,
    exports,
    log,
    clock,
    // Asked of the core each time, as a later session may have another relay
    fetchAs:
      tag =>
      (...args) =>
        Object(core.relay).fetchAs(tag)(...args),
    operations: createOperationsPort(live.operations),
    report: createReporter({ file: REPORT_FILE }),
    state: core.generations
  });

  // The registry outlives a session's code, so each session and each changed option says the bound anew
  live.operations.setMaxOperationMinutes(options.maxOperationMinutes);

  async function closeRelay() {
    await core.relay?.close();
    core.relay = undefined;
  }

  /** Takes no more of what changes; set once something listens. */
  const listening = {
    detach() {
      return Promise.resolve();
    }
  };

  /**
   * Ends everything but the output channel, which says why. One failing step does not leave the rest running.
   * @returns {Promise<import("./state/result.cjs").Result<undefined>>} A failure when a step threw
   */
  async function end() {
    const steps = [
      () => listening.detach(),
      () => generations.stopAll(),
      () =>
        logDisposeErrors({
          errors: live.dispose(),
          log
        }),
      () => core.host?.runner.close(),
      () => core.host?.server.close(),
      closeRelay,
      unhookRequire
    ];
    return runSteps({
      steps,
      log
    });
  }

  async function discardCore() {
    graph.adopt();
    await end();
    output.dispose();
  }
  ledger.end = discardCore;

  try {
    function createRunner() {
      const { createNativeRunner } = require("../native/native-runner.cjs");
      return createNativeRunner({
        options,
        api: live.api,
        fetch: (...args) => Object(core.relay).fetch(...args),
        handles: live.handles,
        log: message => ports.log(message),
        async onEdited(ids) {
          await ports.recordEdits(ids);
        },
        onReconfigured: () => ports.reconfigure()
      });
    }
    core.host ??= await createRunner();
    ports.ownerOf = () =>
      createOwnerLookup({
        evaluatedModules: Object(core.host).runner.evaluatedModules,
        discover
      })();
    async function replaceRunner() {
      const next = await createRunner();
      const previous = core.host;
      core.host = next;
      await previous?.runner.close();
      await previous?.server.close();
    }
    /** @param {string} name */
    function isFailed(name) {
      return failedNames(/** @type {import("./state/states.cjs").SwapperState} */ (core.swapper)).includes(name);
    }
    const swapper = createSwapper({
      runner: () => Object(core.host).runner,
      replaceRunner,
      generations,
      clock,
      runInScope: live.runInScope,
      log,
      root: options.root,
      discover,
      beforeStart: companions.reconcile,
      state: core.swapper
    });
    ports.recordEdits = swapper.record;
    ports.reconfigure = swapper.reconfigure;

    if (!handed) {
      // The plan says whether the code runs here at all, before any of it does
      await companions.reconcile();
      await swapper.start();
      await live.closeOrphanPanels();
    }

    generations.handOut();

    refresh = views => {
      swapper.restart(() => live.forgetViews(views));
    };
    restartAll = () => {
      swapper.restart(() => discover().map(({ name }) => name));
    };
    /** Starts or stops what the workspace or the plan now allows, then hands a renamed extension over. */
    async function settle() {
      await swapper.record([]);
      await companions.handOver();
    }
    async function followPlan() {
      await companions.reconcile();
      await settle();
    }
    const stopListening = listenForSignals({
      seen: core.seenSignal ?? ledger.seenSignal,
      onReconfigure(next) {
        Object.assign(options, next);
        live.operations.setMaxOperationMinutes(options.maxOperationMinutes);
        swapper.reconfigure();
      },
      onReplace(next, change) {
        const before = JSON.stringify(options);
        Object.assign(options, next);
        replace(
          addPending({
            ledger,
            change: replacement({
              change,
              isOptionsChanged: JSON.stringify(options) !== before
            })
          })
        );
      },
      log
    });
    const stopFollowing = companions.watch(followPlan);
    const stopWorkspace = companions.watchWorkspace(settle);
    const stopBundles = companions.watchBundles(swapper.recordUsers);
    const stopAssets = companions.watchAssets(files => {
      // What a tree shows is asked for again, for the icons' new content
      if (files.some(isImageFile)) {
        live.refreshTrees();
      }

      swapper.recordReaders(files);
    });
    // Strings are already on screen, so a changed translation starts every entrypoint anew
    const stopTranslations = l10n?.watch(() => swapper.restart(() => discover().map(({ name }) => name)));
    async function detach() {
      listening.detach = () => Promise.resolve();
      core.seenSignal = stopListening();
      ledger.seenSignal = core.seenSignal;
      stopFollowing();
      stopWorkspace();
      stopBundles();
      stopAssets();
      stopTranslations?.();
      await swapper.close();
    }
    listening.detach = detach;

    if (handed) {
      // What was added meanwhile
      await companions.reconcile();

      if (core.swapper.isReconfigureNeeded) {
        await swapper.reconfigure();
      } else {
        await swapper.record([]);
      }

      await companions.handOver();
      log("Took over the changed loader runtime");
    }

    if (!handed) {
      await companions.handOver();
    }

    if (isTakeover) {
      const running = new Set(generations.names().filter(name => !isFailed(name)));
      const checked = checkTakeover({
        discovered: discover(),
        expected: ledger.expected,
        running
      });
      if (!checked.ok) {
        // The guard answers a failed takeover with the previous runtime, which only a throw tells the loader
        throw new Error(checked.error.message);
      }
    }

    settlePending(ledger);

    if (ledger.notice) {
      log(ledger.notice);
      ledger.notice = undefined;
    }

    /** Ends this session's code. What runs detached is left, as a successor session takes it over. */
    async function endSession() {
      await detach();
      await end();
      output.dispose();
      ledger.end = undefined;
    }

    /** The end of the extension: the only time what runs detached is aborted. */
    async function stop() {
      live.operations.dispose();
      await endSession();
    }

    /** @param {Change} change */
    async function release(change) {
      graph.adopt();
      ledger.expected = generations.names().filter(name => !isFailed(name));
      const plan = planSwap({
        changes: {
          modules: change.modules,
          restart: restartOf(change)
        }
      });
      if (plan.kind === PlanKind.PENDING_RELOAD) {
        log(plan.reason);
      }

      const isEverythingStale = plan.kind === PlanKind.RESTART_HOST && plan.scope === RestartScope.EVERYTHING;
      if (isEverythingStale) {
        await endSession();
        return undefined;
      }

      await detach();
      core.swapper.isReconfigureNeeded ||= plan.kind === PlanKind.RESTART_HOST;

      const isRelayStale = plan.kind !== PlanKind.PENDING_RELOAD && plan.closesRelay;
      if (isRelayStale) {
        await closeRelay();
      }

      unhookRequire();
      core.discard = discardCore;
      return core;
    }
    return {
      log: message => log(loaderLine(message)),
      release,
      stop
    };
  } catch (error) {
    await end();
    ledger.end = undefined;
    log(`Could not start the extension\n${describeError(error)}`);
    throw error;
  }
}

/** @type {(startup: Startup) => Promise<Session>} */
const start = guardStart({
  graph,
  startSession
});

module.exports = { start };
