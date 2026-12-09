// Starting a session: binding the core, running the entrypoints or taking over those the previous one left running

import { stripVTControlCharacters } from "node:util";

import type { ExtensionContext } from "vscode";

import { followCompanions } from "#runtime/companions/follow.ts";
import { bindCore, createCore } from "#runtime/host/core.ts";
import { createGenerations } from "#runtime/host/generations.ts";
import { recording, sweep } from "#runtime/host/guard/ledger.ts";
import type { Guarded } from "#runtime/host/guard/start.ts";
import { checkTakeover } from "#runtime/host/guard/steps.ts";
import { settlePending } from "#runtime/host/guard/takeover.ts";
import { vscodeModule } from "#runtime/host/guard/vscode-module.ts";
import { describeError, logDisposeErrors } from "#runtime/host/log.ts";
import { createReporter, REPORT_FILE } from "#runtime/host/signal/signals.ts";
import type { Startup } from "#runtime/host/state/session-types.ts";
import { createOperationsPort } from "#runtime/live/operations/host-port.ts";
import { VSCODE_SPECIFIER } from "#runtime/native/options.ts";
import { createRelay } from "#runtime/relay/relay.ts";
import { hookRequire } from "#runtime/require-hook.ts";
import { takeOver } from "#runtime/swap/handover.ts";
import { isTypedAs } from "#runtime/swap/stand-in-type.ts";

import { createEnding, healthyNames } from "./ending.ts";
import { startEngine } from "./engine.ts";
import { discoverModule } from "./modules.ts";
import { startWatching } from "./watching.ts";

/** Starts the entrypoints, or takes over what the previous session released. */
export async function startSession(
  startup: Startup &
    Guarded & {
      /** The modules of the session */
      graph: { adopt(): void };
    }
) {
  const { options, context, exports, handed: released, isTakeover, ledger, failure, graph } = startup;
  // VS Code passes the whole context; the loader's own part of it is all its callers are asked for
  if (!isTypedAs<ExtensionContext>(context)) {
    throw new TypeError("The extension has no context");
  }

  const vscode = recording({
    ledger,
    vscode: vscodeModule()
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
    context,
    options
  });

  function log(message: string) {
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

    const discovery = discoverModule();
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

  // Nothing to restart until the swapper runs
  const hooks: {
    refresh?: (views: string[]) => void;
    restartAll?: () => void;
  } = {};
  const companions = followCompanions({
    vscode,
    context,
    visibleViews: live.visibleViews,
    log,
    onAdded: views => hooks.refresh?.(views),
    onDependencies: () => hooks.restartAll?.(),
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
      (...args) => {
        if (!core.relay) {
          throw new TypeError("The relay is closed");
        }

        return core.relay.fetchAs(tag)(...args);
      },
    operations: createOperationsPort(live.operations),
    report: createReporter({ file: REPORT_FILE }),
    state: core.generations
  });

  // The registry outlives a session's code, so each session and each changed option says the bound anew
  live.operations.setMaxOperationMinutes(options.maxOperationMinutes);

  const ending = createEnding({
    core,
    graph,
    ledger,
    generations,
    live,
    unhookRequire,
    log
  });
  ledger.end = ending.discardCore;

  try {
    const swapper = await startEngine({
      core,
      options,
      live,
      generations,
      clock,
      discover,
      log,
      beforeStart: companions.reconcile
    });
    if (!handed) {
      // The plan says whether the code runs here at all, before any of it does
      await companions.reconcile();
      await swapper.start();
      await live.closeOrphanPanels();
    }

    generations.handOut();

    function restartAll() {
      swapper.restart(() => discover().map(({ name }) => name));
    }
    hooks.refresh = views => {
      swapper.restart(() => live.forgetViews(views));
    };
    hooks.restartAll = restartAll;
    const stopWatching = startWatching({
      startup,
      ledger,
      seen: core.seenSignal ?? ledger.seenSignal,
      companions,
      swapper,
      live,
      l10n,
      restartAll,
      log
    });
    ending.onDetach(async () => {
      core.seenSignal = stopWatching();
      ledger.seenSignal = core.seenSignal;
      await swapper.close();
    });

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
      const checked = checkTakeover({
        discovered: discover(),
        expected: ledger.expected,
        running: new Set(
          healthyNames({
            core,
            generations
          })
        )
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

    return ending.session;
  } catch (error) {
    await ending.end();
    ledger.end = undefined;
    log(`Could not start the extension\n${describeError(error)}`);
    throw error;
  }
}
