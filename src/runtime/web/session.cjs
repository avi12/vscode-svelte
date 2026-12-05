// @ts-check
// The loader of a web extension host: the swapper, generations and live API of the desktop one, over modules the dev
// bridge serves by HTTP. A web worker installs nothing and starts no process, so there are no companions and no relay
"use strict";
const vscode = require("vscode");
const { createGenerations } = require("../host/generations.cjs");
const { describeError, logDisposeErrors } = require("../host/log.cjs");
const { createOwnerLookup } = require("../host/module-graph.cjs");
const { createSwapper } = require("../host/swapper.cjs");
const { createLiveApi } = require("../live-api.cjs");
const { createGenerationClock } = require("../relay/generation-clock.cjs");
const { EVENT, ROUTE } = require("./protocol.cjs");
const { createWebRunner } = require("./runner.cjs");

const OUTPUT_CHANNEL_NAME = "vscode-svelte";
const RETRY_MILLISECONDS = 1000;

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
  /** @param {{ route: string, query?: Record<string, string>, method?: string }} request */
  async function ask({ route, query = {}, method = "GET" }) {
    const search = new URLSearchParams(query).toString();
    const response = await fetch(`${url}/${route}?${search}`, { method });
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
    /** @param {number} epoch @returns {Promise<BridgeEvent>} */
    next: epoch =>
      ask({
        route: ROUTE.NEXT,
        query: {
          epoch: String(epoch)
        }
      }),
    applied: () =>
      ask({
        route: ROUTE.APPLIED,
        method: "POST"
      }),
    module: (/** @type {string} */ id) =>
      code({
        route: ROUTE.MODULE,
        query: {
          id
        }
      }),
    dependency: (/** @type {string} */ file) =>
      code({
        route: ROUTE.DEPENDENCY,
        query: {
          url: file
        }
      })
  };
}

/** @typedef {ReturnType<typeof createBridge>} Bridge */

/**
 * Starts the entrypoints and keeps them at their latest version until `isStopped`.
 * @param {object} parts
 * @param {Bridge} parts.bridge
 * @param {import("vscode").ExtensionContext} parts.context
 * @param {Record<string, unknown>} parts.exports
 * @param {(message: string) => void} parts.log
 */
async function startSession({ bridge, context, exports, log }) {
  let hello = await bridge.hello();
  /** @type {ReturnType<typeof createWebRunner> | undefined} */
  let runner;
  const clock = createGenerationClock();
  const live = createLiveApi({
    vscode,
    swapMessage: hello.swapMessage,
    ownerOf: () =>
      runner &&
      createOwnerLookup({
        evaluatedModules: runner.evaluatedModules,
        discover: () => hello.entrypoints
      })(),
    panelState: context.workspaceState
  });
  function createRunner() {
    return createWebRunner({
      fetchModule: bridge.module,
      fetchDependency: bridge.dependency,
      api: live.api,
      preamble: `const ${hello.originGlobal}=${JSON.stringify(hello.origin)};`
    });
  }
  runner = createRunner();
  const generations = createGenerations({
    context,
    live,
    exports,
    log,
    clock
  });
  const swapper = createSwapper({
    runner: () => /** @type {ReturnType<typeof createWebRunner>} */ (runner),
    async replaceRunner() {
      hello = await bridge.hello();
      runner = createRunner();
    },
    generations,
    clock,
    runInScope: live.runInScope,
    log,
    root: hello.root,
    discover: () => hello.entrypoints
  });
  await swapper.start();
  await live.closeOrphanPanels();
  let isStopped = false;
  let { epoch } = hello;

  /** @param {BridgeEvent} event */
  async function apply(event) {
    if (event.type === EVENT.RESET) {
      epoch = event.epoch;
      swapper.reconfigure();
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
        await apply(await bridge.next(epoch));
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

  return async function stop() {
    isStopped = true;
    await swapper.close();
    await generations.stopAll();
    logDisposeErrors({
      errors: live.dispose(),
      log
    });
  };
}

/** The Node globals the live API calls, which a web worker lacks. */
function provideNodeGlobals() {
  const scope = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (globalThis));
  scope["setImmediate"] ??= (/** @type {(...args: unknown[]) => void} */ task, /** @type {unknown[]} */ ...args) =>
    setTimeout(task, 0, ...args);
  scope["clearImmediate"] ??= (/** @type {number} */ timer) => clearTimeout(timer);
}

/**
 * The extension's entry, which `dev --web` writes to the manifest's `browser`.
 * @param {{ url: string }} options
 */
function createWebLoader({ url }) {
  provideNodeGlobals();
  /** @type {(() => Promise<void>) | undefined} */
  let stop;
  return {
    /** @param {import("vscode").ExtensionContext} context */
    async activate(context) {
      const output = vscode.window.createOutputChannel(OUTPUT_CHANNEL_NAME, { log: true });
      context.subscriptions.push(output);
      /** @param {string} message */
      function log(message) {
        output.info(message);
      }
      /** @type {Record<string, unknown>} */
      const exports = {};
      try {
        stop = await startSession({
          bridge: createBridge(url),
          context,
          exports,
          log
        });
      } catch (error) {
        log(`Could not start; run \`vscode-svelte dev --web\`, then reload the window\n${describeError(error)}`);
        throw error;
      }

      return exports;
    },
    async deactivate() {
      await stop?.();
    }
  };
}

module.exports = { createWebLoader };
