// One run of the web runtime's code over what outlives it: the swapper, generations and live API of the desktop one,
// over modules the dev bridge serves by HTTP. A web worker installs nothing and starts no process, so there are no
// companions. `loader.cjs` replaces this with the bridge's newer bundle when the runtime changes

import * as vscode from "vscode";
import * as zod from "zod/mini";

import { createPlanApplier } from "#runtime/companions/apply.ts";
import type { CompanionIo } from "#runtime/companions/extensions/reconcile.ts";
import { staleUnits } from "#runtime/host/changes/units.ts";
import { createGenerations } from "#runtime/host/generations.ts";
import type { GenerationsState } from "#runtime/host/generations.ts";
import { describeError, logDisposeErrors } from "#runtime/host/log.ts";
import { createOwnerLookup } from "#runtime/host/module-graph.ts";
import { createSwapperState } from "#runtime/host/state/states.ts";
import { createSwapper } from "#runtime/host/swapper.ts";
import type { SwapperState } from "#runtime/host/swapper.ts";
import { createLiveApi } from "#runtime/live-api.ts";
import { isImageFile } from "#runtime/live/kept/views/icon-files.ts";
import { createOperationsPort } from "#runtime/live/operations.ts";
import { createGenerationClock } from "#runtime/relay/generation-clock.ts";
import { provideZod } from "#runtime/shared/zod/instance.ts";
import { CORE_VERSION, takeOver } from "#runtime/swap/handover.ts";
import { createStore } from "#runtime/swap/kernel.ts";

import type { Startup } from "./loader.ts";
import type { Session } from "./loader.ts";
import { EVENT, planKey, POST, QUERY, ROUTE } from "./protocol.ts";
import type { Hello } from "./protocol.ts";
import type { BridgeEvent } from "./protocol.ts";
import type { CodeAnswer } from "./protocol.ts";
import { createWebRelay } from "./relay.ts";
import { createWebRunner } from "./runner.ts";

const RETRY_MILLISECONDS = 1000;
/** A web extension host's `getExtension` sees no companion, so VS Code is given this long to follow its list. */
const FOLLOW_MILLISECONDS = 1000;

function delay(milliseconds: number) {
  return new Promise(resolve => {
    setTimeout(resolve, milliseconds);
  });
}

/** @param url - The bridge's address, with its secret path. */
function createBridge(url: string) {
  async function ask({
    route,
    query = {},
    method = "GET",
    body
  }: {
    route: string;
    query?: Record<string, string>;
    method?: string;
    body?: unknown;
  }) {
    const search = new URLSearchParams(query).toString();
    const response = await fetch(`${url}/${route}?${search}`, {
      method,
      ...(body !== undefined && {
        body: JSON.stringify(body)
      })
    });
    if (!response.ok) {
      throw new Error(`The dev bridge answered ${response.status} to ${route}`);
    }

    return response.json();
  }

  async function code({ route, query }: { route: string; query: Record<string, string> }) {
    const answer: CodeAnswer = await ask({
      route,
      query
    });
    if ("error" in answer) {
      throw new Error(answer.error);
    }

    return answer.code;
  }

  return {
    hello: () => ask({ route: ROUTE.HELLO }),
    next: ({ epoch, plan }: { epoch: number; plan: string }) =>
      ask({
        route: ROUTE.NEXT,
        query: {
          [QUERY.EPOCH]: String(epoch),
          [QUERY.PLAN]: planKey(plan)
        }
      }),
    plan: () => ask({ route: ROUTE.PLAN }),
    companions: {
      readList: () => ask({ route: ROUTE.LIST }),
      changeList: async change =>
        ask({
          route: ROUTE.LIST,
          method: POST,
          body: change(await ask({ route: ROUTE.LIST }))
        }),
      touch: async files =>
        files.length > 0 &&
        ask({
          route: ROUTE.TOUCH,
          method: POST,
          body: files
        }),
      followMilliseconds: FOLLOW_MILLISECONDS,
      // A web worker's `Uri.file` takes no `\`
      locate: location => location.replaceAll("\\", "/")
    } as CompanionIo,
    applied: () =>
      ask({
        route: ROUTE.APPLIED,
        method: POST
      }),
    module: (id: string) =>
      code({
        route: ROUTE.MODULE,
        query: {
          [QUERY.ID]: id
        }
      }),
    dependency: (file: string) =>
      code({
        route: ROUTE.DEPENDENCY,
        query: {
          [QUERY.URL]: file
        }
      })
  };
}

/** What outlives a session, for the next one to take over. */
function createWebCore(hello: Hello) {
  const ports: { ownerOf: () => string | undefined } = { ownerOf: () => undefined };
  return {
    version: CORE_VERSION,
    /** Stops all that was released, for a next session that cannot take it over. */
    discard: undefined as (() => Promise<void>) | undefined,
    store: createStore(),
    ports,
    relay: undefined as ReturnType<typeof createWebRelay> | undefined,
    runner: undefined as ReturnType<typeof createWebRunner> | undefined,
    generations: {
      running: new Map(),
      reported: new Set()
    } as GenerationsState,
    swapper: createSwapperState() as SwapperState,
    /** The server's start the loaded modules are of. */
    epoch: hello.epoch
  };
}

type WebCore = ReturnType<typeof createWebCore>;

/**
 * Starts the entrypoints, or takes over those the previous session left running, and keeps them at their latest
 * version.
 */
export async function start({ url, context, exports, log, replace, handed: released }: Startup): Promise<Session> {
  provideZod(zod);
  provideNodeGlobals();
  const bridge = createBridge(url);
  let hello = await bridge.hello();
  const handed = await takeOver(released as WebCore | undefined);
  const core = handed ?? createWebCore(hello);
  const { store, ports } = core;
  const live = createLiveApi({
    hasPageClient: true,
    vscode,
    swapMessage: hello.swapMessage,
    ownerOf: () => ports.ownerOf(),
    note: log,
    panelState: context.workspaceState,
    manifest: () => Object(context).extension?.packageJSON,
    ownId: () => Object(context).extension?.id,
    store
  });
  const clock = createGenerationClock(store);
  const relay = (core.relay ??= createWebRelay({
    clock,
    currentScope: live.currentScope
  }));
  function createRunner() {
    return createWebRunner({
      fetchModule: bridge.module,
      fetchDependency: bridge.dependency,
      api: live.api,
      preamble: `const ${hello.originGlobal}=${JSON.stringify(hello.origin)};`,
      fetch: relay.fetch,
      handles: live.handles
    });
  }
  core.runner ??= createRunner();
  function runner() {
    return core.runner as ReturnType<typeof createWebRunner>;
  }
  ports.ownerOf = () =>
    createOwnerLookup({
      evaluatedModules: runner().evaluatedModules,
      discover: () => hello.entrypoints
    })();
  const generations = createGenerations({
    context,
    live,
    exports,
    log,
    clock,
    fetchAs: relay.fetchAs,
    operations: createOperationsPort(live.operations),
    state: core.generations
  });
  let planText = (await bridge.plan()).text;
  const applyPlan = createPlanApplier({
    vscode,
    context,
    visibleViews: live.visibleViews,
    log,
    onAdded(views) {
      swapper.restart(() => live.forgetViews(views));
    },
    readPlan: () => planText,
    // A web host installs no extensions
    io: {
      ...bridge.companions,
      isInstalling: false
    }
  });
  const swapper = createSwapper({
    beforeStart: applyPlan,
    runner,
    async replaceRunner() {
      hello = await bridge.hello();
      core.runner = createRunner();
    },
    generations,
    clock,
    runInScope: live.runInScope,
    log,
    root: hello.root,
    discover: () => hello.entrypoints,
    state: core.swapper
  });
  await applyPlan();

  if (!handed) {
    await swapper.start();
    await live.closeOrphanPanels();
  } else if (core.swapper.isReconfigureNeeded) {
    swapper.reconfigure();
  } else {
    await swapper.record([]);
    log("Took over the changed web runtime");
  }

  generations.handOut();
  let isStopped = false;

  async function apply(event: BridgeEvent) {
    if (event.type === EVENT.RESET) {
      core.epoch = event.epoch;
      swapper.reconfigure();
      return;
    }

    if (event.type === EVENT.PLAN) {
      planText = (await bridge.plan()).text;
      await applyPlan();
      return;
    }

    if (event.type === EVENT.BUNDLES) {
      swapper.recordUsers(event.ids);
      return;
    }

    if (event.type === EVENT.ASSETS) {
      // The worker cannot rename an image, and VS Code keeps the one it has for a URL
      if (event.ids.some(isImageFile)) {
        log("Reload the window to see an edited icon that VS Code already shows");
      }

      swapper.recordReaders(event.ids);
      return;
    }

    if (event.type === EVENT.RUNTIME) {
      replace(event.ids);
      return;
    }

    if (event.type === EVENT.UPDATE) {
      hello = {
        ...hello,
        entrypoints: event.entrypoints
      };
      await swapper.record(event.ids);
      await bridge.applied();
    }
  }

  async function follow() {
    let isLost = false;
    while (!isStopped) {
      try {
        const event = await bridge.next({
          epoch: core.epoch,
          plan: planText
        });
        // What a released session asked for goes to the next one, which asks again
        if (isStopped) {
          return;
        }

        await apply(event);
        isLost = false;
      } catch (error) {
        if (!isLost) {
          log(`Lost the dev bridge; is \`vscode-svelte dev --web\` running?\n${describeError(error)}`);
        }

        isLost = true;
        await delay(RETRY_MILLISECONDS);
      }
    }
  }
  void follow();

  /** Takes no more of what changes, and resolves once what runs of it is done. */
  async function detach() {
    isStopped = true;
    await swapper.close();
  }

  /** Ends this session's code. What runs detached is left, as a successor session takes it over. */
  async function end() {
    await detach();
    await generations.stopAll();
    logDisposeErrors({
      errors: live.dispose(),
      log
    });
  }

  /** The end of the extension: the only time what runs detached is aborted. */
  async function stop() {
    live.operations.dispose();
    await end();
  }

  return {
    stop,
    /** @param modules - The changed ones, from the runtime's folder */
    async release(modules: string[]) {
      const stale = staleUnits(modules);
      if (stale.isEverything) {
        await end();
        return undefined;
      }

      await detach();

      if (stale.isRunner) {
        core.runner = undefined;
        core.swapper.isReconfigureNeeded = true;
      }

      core.discard = end;
      return core;
    }
  };
}

/** The Node globals the live API calls, which a web worker lacks. */
function provideNodeGlobals() {
  const scope = globalThis as unknown as Record<string, unknown>;
  scope["setImmediate"] ??= (task: (...args: unknown[]) => void, ...args: unknown[]) => setTimeout(task, 0, ...args);
  scope["clearImmediate"] ??= (timer: number) => clearTimeout(timer);
}
