// How a session ends: for good, or handing what runs to the session of the changed runtime

import { PlanKind, planSwap, restartOf, RestartScope } from "#runtime/host/changes/plan.ts";
import type { Core } from "#runtime/host/core.ts";
import type { Generations } from "#runtime/host/generations.ts";
import type { Ledger } from "#runtime/host/guard/ledger.ts";
import { runSteps } from "#runtime/host/guard/steps.ts";
import { loaderLine } from "#runtime/host/guard/takeover.ts";
import { logDisposeErrors } from "#runtime/host/log.ts";
import type { Log } from "#runtime/host/log.ts";
import type { Change, Session } from "#runtime/host/state/session-types.ts";
import { adoptSwapperState, failedNames } from "#runtime/host/state/states.ts";
import type { createLiveApi } from "#runtime/live-api.ts";

/** The entrypoints that run their latest code. */
export function healthyNames({ core, generations }: { core: Core; generations: Generations }) {
  const failed = failedNames(adoptSwapperState(core.swapper));
  return generations.names().filter(name => !failed.includes(name));
}

/** What ends a session. */
export function createEnding({
  core,
  graph,
  ledger,
  generations,
  live,
  unhookRequire,
  log
}: {
  core: Core;
  /** The modules of the session */
  graph: { adopt(): void };
  ledger: Ledger;
  generations: Generations;
  live: ReturnType<typeof createLiveApi>;
  unhookRequire: () => void;
  log: Log;
}) {
  /** Takes no more of what changes; set once something listens. */
  const listening = {
    detach() {
      return Promise.resolve();
    }
  };

  async function detach() {
    const detaching = listening.detach;
    listening.detach = () => Promise.resolve();
    await detaching();
  }

  async function closeRelay() {
    await core.relay?.close();
    core.relay = undefined;
  }

  /**
   * Ends everything but the output channel, which says why. One failing step does not leave the rest running.
   * @returns A failure when a step threw
   */
  function end() {
    const steps = [
      detach,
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
    core.output.dispose();
  }

  /** Ends this session's code. What runs detached is left, as a successor session takes it over. */
  async function endSession() {
    await detach();
    await end();
    core.output.dispose();
    ledger.end = undefined;
  }

  async function release(change: Change) {
    graph.adopt();
    ledger.expected = healthyNames({
      core,
      generations
    });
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

  const session: Session = {
    log: message => log(loaderLine(message)),
    release,
    /** The end of the extension: the only time what runs detached is aborted. */
    async stop() {
      live.operations.dispose();
      await endSession();
    }
  };

  return {
    session,
    end,
    discardCore,
    /** Has the session's end stop what listens, with `detaching`. */
    onDetach(detaching: () => Promise<void>) {
      listening.detach = detaching;
    }
  };
}
