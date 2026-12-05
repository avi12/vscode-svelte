// @ts-check
// The installed extension's entry: serves the host modules through `vscode-hot`, and on every edit
// re-evaluates only the edited modules and their importers, then switches the running generation in place.
"use strict";
const path = require("node:path");
const { stripVTControlCharacters } = require("node:util");
const { followCompanions } = require("./companions/follow.cjs");
const { createGenerations } = require("./host/generations.cjs");
const { describeError, logDisposeErrors } = require("./host/log.cjs");
const { createOwnerLookup } = require("./host/module-graph.cjs");
const { listenForSignals } = require("./host/signals.cjs");
const { createSwapper } = require("./host/swapper.cjs");
const { createLiveApi } = require("./live-api.cjs");
const { createL10n } = require("./live/l10n.cjs");
const { VSCODE_SPECIFIER } = require("./native/options.cjs");
const { createGenerationClock } = require("./relay/generation-clock.cjs");
const { createRelay } = require("./relay/relay.cjs");
const { hookRequire } = require("./require-hook.cjs");

/**
 * The folders whose modules a signal requires anew: they hold no state that outlasts the entrypoints' restart.
 * Must match `vscode-dev`.
 */
const SWAPPABLE_FOLDERS = ["entrypoints", "native"].map(folder => path.join(__dirname, folder) + path.sep);

/** Forgets those modules, so what runs next is made of them as they are on disk now. */
function forgetSwappableModules() {
  for (const file of Object.keys(require.cache)) {
    if (SWAPPABLE_FOLDERS.some(folder => file.startsWith(folder))) {
      delete require.cache[file];
    }
  }
}

const OUTPUT_CHANNEL_NAME = "vscode-svelte";

/** @typedef {import("./host/generations.cjs").ExtensionContext} ExtensionContext */
/** @typedef {import("./native/options.cjs").LoaderOptions} LoaderOptions */

/**
 * @typedef {object} Started
 * @property {(message: string) => void} log  Writes to the output channel of this start
 * @property {() => Promise<void>} stop  Ends everything the start made
 */
/**
 * @typedef {object} Startup
 * @property {LoaderOptions} options  As the installed entry or the last signal gave them
 * @property {ExtensionContext} context  The one VS Code activated the extension with
 * @property {Record<string, unknown>} exports  The extension's `exports`, which VS Code holds for its whole life
 * @property {() => void} replace  Starts the runtime anew from its modules as they are on disk now
 */

/**
 * Requires this module and those it needs as they are on disk now; on a failure the loaded ones stay.
 * @returns {{ start: (startup: Startup) => Promise<Started> }}
 */
function requireRuntimeAnew() {
  const folder = __dirname + path.sep;
  const loaded = Object.entries(require.cache).filter(([file]) => file.startsWith(folder));
  for (const [file] of loaded) {
    delete require.cache[file];
  }

  try {
    return require(__filename);
  } catch (error) {
    Object.assign(require.cache, Object.fromEntries(loaded));
    throw error;
  }
}

/**
 * The extension's entry: activation starts the dev server and every entrypoint, and every edit swaps the affected ones.
 * @param {LoaderOptions} options
 * @returns {{ activate(context: ExtensionContext): Promise<Record<string, unknown>>, deactivate(): Promise<void> }}
 */
function createLoader(options) {
  /** @type {Record<string, unknown>} */
  const exports = {};
  /** @type {Started | undefined} */
  let started;
  /** One replacement at a time. @type {Promise<void>} */
  let replacing = Promise.resolve();
  return {
    async activate(context) {
      let startRuntime = start;
      /** @param {typeof start} next */
      function run(next) {
        return next({
          options,
          context,
          exports,
          replace
        });
      }
      async function replaceNow() {
        const previous = started;
        if (!previous) {
          return;
        }

        let next;
        try {
          next = requireRuntimeAnew().start;
        } catch (error) {
          previous.log(
            `Could not apply the changed loader
${Object(error).stack ?? error}`
          );
          return;
        }

        await previous.stop();
        try {
          started = await run(next);
          startRuntime = next;
        } catch {
          // The failed start said why; what ran before runs again
          started = await run(startRuntime);
        }
      }
      function replace() {
        replacing = replacing.then(replaceNow);
      }
      started = await run(startRuntime);
      return exports;
    },
    async deactivate() {
      await replacing;
      const stopping = started;
      started = undefined;
      await stopping?.stop();
    }
  };
}

/**
 * Starts the entrypoints.
 * @param {Startup} startup
 * @returns {Promise<Started>}
 */
async function start({ options, context, exports, replace }) {
  // Required from here, not from the host modules: VS Code answers by the requiring file's path, and this one
  // is inside the extension
  const vscode = require("vscode");
  const output = vscode.window.createOutputChannel(OUTPUT_CHANNEL_NAME);
  /** @param {string} message */
  function log(message) {
    output.appendLine(stripVTControlCharacters(message));
  }
  function discover() {
    // Required here, so it is the version on disk after a signal
    const { discoverEntrypoints } = require("./entrypoints/discover.cjs");
    return discoverEntrypoints({
      root: options.root,
      folder: options.entrypointsFolder,
      pageEntry: options.pageEntry
    }).hosts;
  }
  /** @type {(() => string | undefined) | undefined} */
  let lookUpOwner;
  const l10n = createL10n({
    vscode,
    root: options.root,
    log
  });
  const live = createLiveApi({
    vscode,
    l10n: l10n?.api,
    swapMessage: options.swapMessage,
    ownerOf: () => lookUpOwner?.(),
    panelState: context.workspaceState
  });
  const unhookRequire = hookRequire({
    root: options.root,
    specifier: VSCODE_SPECIFIER,
    api: live.api
  });
  const clock = createGenerationClock();
  // Outside the module runner, so it and the requests it holds outlive every swap and every new runner
  const relay = createRelay({
    binary: () => options.relayBinary,
    packageFolder: options.packageFolder,
    log,
    clock,
    currentScope: live.currentScope
  });
  /** @type {((views: string[]) => void) | undefined} */
  let refresh;
  const companions = followCompanions({
    vscode,
    context: /** @type {import("vscode").ExtensionContext} */ (context),
    visibleViews: live.visibleViews,
    log,
    onAdded: views => refresh?.(views)
  });
  const generations = createGenerations({
    context,
    live,
    exports,
    log,
    clock,
    fetchAs: relay.fetchAs
  });
  /** @type {((ids: string[]) => Promise<void>) | undefined} */
  let recordEdits;
  /** @type {(() => void) | undefined} */
  let reconfigure;
  try {
    function createRunner() {
      const { createNativeRunner } = require("./native/native-runner.cjs");
      return createNativeRunner({
        options,
        api: live.api,
        fetch: relay.fetch,
        log,
        onEdited: ids => recordEdits?.(ids) ?? Promise.resolve(),
        onReconfigured: () => reconfigure?.()
      });
    }
    let host = await createRunner();
    lookUpOwner = () =>
      createOwnerLookup({
        evaluatedModules: host.runner.evaluatedModules,
        discover
      })();
    async function replaceRunner() {
      const next = await createRunner();
      const previous = host;
      host = next;
      await previous.runner.close();
      await previous.server.close();
    }
    const swapper = createSwapper({
      runner: () => host.runner,
      replaceRunner,
      generations,
      clock,
      runInScope: live.runInScope,
      log,
      root: options.root,
      discover,
      beforeStart: companions.reconcile
    });
    recordEdits = swapper.record;
    reconfigure = swapper.reconfigure;
    await swapper.start();
    refresh = views => {
      swapper.restart(() => live.forgetViews(views));
    };
    await live.closeOrphanPanels();
    const stopListening = listenForSignals({
      onReconfigure(next) {
        Object.assign(options, next);
        forgetSwappableModules();
        swapper.reconfigure();
      },
      onReplace(next) {
        Object.assign(options, next);
        replace();
      },
      log
    });
    const stopFollowing = companions.watch(companions.reconcile);
    const stopBundles = companions.watchBundles(swapper.recordUsers);
    // Strings are already on screen, so a changed translation starts every entrypoint anew
    const stopTranslations = l10n?.watch(() => swapper.restart(() => discover().map(({ name }) => name)));
    async function stop() {
      stopListening();
      stopFollowing();
      stopBundles();
      stopTranslations?.();
      await swapper.close();
      await generations.stopAll();
      logDisposeErrors({
        errors: live.dispose(),
        log
      });
      await host.runner.close();
      await host.server.close();
      await relay.close();
      unhookRequire();
      output.dispose();
    }
    return {
      log,
      stop
    };
  } catch (error) {
    await relay.close();
    unhookRequire();
    log(`Could not start the extension\n${describeError(error)}`);
    throw error;
  }
}

module.exports = {
  createLoader,
  start
};
