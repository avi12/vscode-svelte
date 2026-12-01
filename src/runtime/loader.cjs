// @ts-check
// The installed extension's entry: serves the host modules through the extension's own Vite, and on every edit
// re-evaluates only the edited modules and their importers, then switches the running generation in place.
"use strict";
const { stripVTControlCharacters } = require("node:util");
const { discoverEntrypoints } = require("./entrypoints/discover.cjs");
const { createGenerations } = require("./host/generations.cjs");
const { describeError, logDisposeErrors } = require("./host/log.cjs");
const { createOwnerLookup } = require("./host/module-graph.cjs");
const { listenForSignals } = require("./host/signals.cjs");
const { createSwapper } = require("./host/swapper.cjs");
const { createHostRunner, VSCODE_SPECIFIER } = require("./host/vite-runner.cjs");
const { createLiveApi } = require("./live-api.cjs");
const { hookRequire } = require("./require-hook.cjs");

const OUTPUT_CHANNEL_NAME = "vscode-svelte";

/** @typedef {import("./host/generations.cjs").ExtensionContext} ExtensionContext */
/** @typedef {import("./host/vite-runner.cjs").LoaderOptions} LoaderOptions */

/**
 * The extension's entry: activation starts Vite and every entrypoint, and every edit swaps the affected ones.
 * @param {LoaderOptions} options
 * @returns {{ activate(context: ExtensionContext): Promise<Record<string, unknown>>, deactivate(): Promise<void> }}
 */
function createLoader(options) {
  /** @type {(() => Promise<void>) | undefined} */
  let shutdown;
  return {
    async activate(context) {
      const started = await start({
        options,
        context
      });
      shutdown = started.stop;
      return started.exports;
    },
    async deactivate() {
      const stopping = shutdown;
      shutdown = undefined;
      await stopping?.();
    }
  };
}

/**
 * Starts the entrypoints; returns the extension's exports and what stops them again.
 * @param {{ options: LoaderOptions, context: ExtensionContext }} startup
 * @returns {Promise<{ exports: Record<string, unknown>, stop: () => Promise<void> }>}
 */
async function start({ options, context }) {
  // Required from here, not from the host modules: VS Code answers by the requiring file's path, and this one
  // is inside the extension
  const vscode = require("vscode");
  const output = vscode.window.createOutputChannel(OUTPUT_CHANNEL_NAME);
  /** @param {string} message */
  function log(message) {
    output.appendLine(stripVTControlCharacters(message));
  }
  function discover() {
    return discoverEntrypoints({
      root: options.root,
      folder: options.entrypointsFolder,
      pageEntry: options.pageEntry
    }).hosts;
  }
  /** @type {(() => string | undefined) | undefined} */
  let lookUpOwner;
  const live = createLiveApi({
    vscode,
    swapMessage: options.swapMessage,
    reloadMarker: options.reloadMarker,
    ownerOf: () => lookUpOwner?.(),
    panelState: context.workspaceState
  });
  const unhookRequire = hookRequire({
    root: options.root,
    specifier: VSCODE_SPECIFIER,
    api: live.api
  });
  const generations = createGenerations({
    context,
    live,
    log
  });
  /** @type {((ids: string[]) => void) | undefined} */
  let recordEdits;
  /** @type {(() => void) | undefined} */
  let reconfigure;
  try {
    function createRunner() {
      return createHostRunner({
        options,
        api: live.api,
        log,
        onEdited: ids => recordEdits?.(ids),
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
      runInScope: live.runInScope,
      log,
      root: options.root,
      discover
    });
    recordEdits = swapper.record;
    reconfigure = swapper.reconfigure;
    await swapper.start();
    await live.closeOrphanPanels();
    const stopListening = listenForSignals({
      onReconfigure: swapper.reconfigure,
      log
    });
    async function stop() {
      stopListening();
      await swapper.close();
      await generations.stopAll();
      logDisposeErrors({
        errors: live.dispose(),
        log
      });
      await host.runner.close();
      await host.server.close();
      unhookRequire();
      output.dispose();
    }
    return {
      exports: generations.exports,
      stop
    };
  } catch (error) {
    unhookRequire();
    log(`Could not start the extension\n${describeError(error)}`);
    throw error;
  }
}

module.exports = { createLoader };
