// @ts-check
// One run of the web runtime's code over what outlives it: the swapper, generations and live API of the desktop one,
// over modules the dev bridge serves by HTTP. A web worker installs nothing and starts no process, so there are no
// companions. `loader.cjs` replaces this with the bridge's newer bundle when the runtime changes
"use strict";
const vscode = require("vscode");
const { createPlanApplier } = require("../companions/apply.cjs");
const { createGenerations } = require("../host/generations.cjs");
const { describeError, logDisposeErrors } = require("../host/log.cjs");
const { createOwnerLookup } = require("../host/module-graph.cjs");
const { createSwapperState } = require("../host/state/states.cjs");
const { createSwapper } = require("../host/swapper.cjs");
const { staleUnits } = require("../host/changes/units.cjs");
const { createLiveApi } = require("../live-api.cjs");
const { createOperationsPort } = require("../live/operations.cjs");
const { isImageFile } = require("../live/kept/views/icon-files.cjs");
const { createGenerationClock } = require("../relay/generation-clock.cjs");
const { CORE_VERSION, takeOver } = require("../swap/handover.cjs");
const { createStore } = require("../swap/kernel.cjs");
const { EVENT, planKey, POST, QUERY, ROUTE } = require("./protocol.cjs");
const { createWebRelay } = require("./relay.cjs");
const { createWebRunner } = require("./runner.cjs");

const RETRY_MILLISECONDS = 1000;
/** A web extension host's `getExtension` sees no companion, so VS Code is given this long to follow its list. */
const FOLLOW_MILLISECONDS = 1000;

/** @typedef {import("./protocol.cjs").Hello} Hello */
/** @typedef {import("./protocol.cjs").BridgeEvent} BridgeEvent */

/** @param {number} milliseconds */
function delay(milliseconds) {
  return new Promise(resolve => {
    setTimeout(resolve, milliseconds);
  });
}

/** @param {string} url The bridge's address, with its secret path. */
function createBridge(url) {
  /** @param {{ route: string, query?: Record<string, string>, method?: string, body?: unknown }} request */
  async function ask({ route, query = {}, method = "GET", body }) {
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

  /** @param {{ route: string, query: Record<string, string> }} request */
  async function code({ route, query }) {
    /** @type {import("./protocol.cjs").CodeAnswer} */
    const answer = await ask({
      route,
      query
    });
    if ("error" in answer) {
      throw new Error(answer.error);
    }

    return answer.code;
  }

  return {
    /** @returns {Promise<Hello>} */
    hello: () => ask({ route: ROUTE.HELLO }),
    /** @param {{ epoch: number, plan: string }} held @returns {Promise<BridgeEvent>} */
    next: ({ epoch, plan }) =>
      ask({
        route: ROUTE.NEXT,
        query: {
          [QUERY.EPOCH]: String(epoch),
          [QUERY.PLAN]: planKey(plan)
        }
      }),
    /** @returns {Promise<{ text: string }>} */
    plan: () => ask({ route: ROUTE.PLAN }),
    /** @type {import("../companions/extensions/reconcile.cjs").CompanionIo} */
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
    },
    applied: () =>
      ask({
        route: ROUTE.APPLIED,
        method: POST
      }),
    module: (/** @type {string} */ id) =>
      code({
        route: ROUTE.MODULE,
        query: {
          [QUERY.ID]: id
        }
      }),
    dependency: (/** @type {string} */ file) =>
      code({
        route: ROUTE.DEPENDENCY,
        query: {
          [QUERY.URL]: file
        }
      })
  };
}

/** @typedef {ReturnType<typeof createBridge>} Bridge */
/** @typedef {import("./loader.cjs").Startup} Startup */
/** @typedef {import("./loader.cjs").Session} Session */

/**
 * What outlives a session, for the next one to take over.
 * @param {import("./protocol.cjs").Hello} hello
 */
function createWebCore(hello) {
  /** @type {{ ownerOf: () => string | undefined }} */
  const ports = { ownerOf: () => undefined };
  return {
    version: CORE_VERSION,
    /** Stops all that was released, for a next session that cannot take it over. */
    discard: /** @type {(() => Promise<void>) | undefined} */ (undefined),
    store: createStore(),
    ports,
    /** @type {ReturnType<typeof createWebRelay> | undefined} */
    relay: undefined,
    /** @type {ReturnType<typeof createWebRunner> | undefined} */
    runner: undefined,
    /** @type {import("../host/generations.cjs").GenerationsState} */
    generations: {
      running: new Map(),
      reported: new Set()
    },
    /** @type {import("../host/swapper.cjs").SwapperState} */
    swapper: createSwapperState(),
    /** The server's start the loaded modules are of. */
    epoch: hello.epoch
  };
}

/** @typedef {ReturnType<typeof createWebCore>} WebCore */

/**
 * Starts the entrypoints, or takes over those the previous session left running, and keeps them at their latest
 * version.
 * @param {Startup} startup
 * @returns {Promise<Session>}
 */
async function start({ url, context, exports, log, replace, handed: released }) {
  provideNodeGlobals();
  const bridge = createBridge(url);
  let hello = await bridge.hello();
  const handed = await takeOver(/** @type {WebCore | undefined} */ (released));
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
    return /** @type {ReturnType<typeof createWebRunner>} */ (core.runner);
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

  /** @param {BridgeEvent} event */
  async function apply(event) {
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
    /** @param {string[]} modules The changed ones, from the runtime's folder */
    async release(modules) {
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
  const scope = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (globalThis));
  scope["setImmediate"] ??= (/** @type {(...args: unknown[]) => void} */ task, /** @type {unknown[]} */ ...args) =>
    setTimeout(task, 0, ...args);
  scope["clearImmediate"] ??= (/** @type {number} */ timer) => clearTimeout(timer);
}

module.exports = { start };
