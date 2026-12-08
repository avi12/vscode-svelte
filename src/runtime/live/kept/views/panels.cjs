// @ts-check
// Webview panels, which stay open across generations with their pages. The new code gets the open one when it creates a
// panel of that view type; one it does not create is handed to it by the command that opened it, or its serializer.
"use strict";
const { createStore } = require("../../../swap/kernel.cjs");
const { createKeptResources } = require("../resources.cjs");

/** @typedef {import("vscode").WebviewPanel} Panel */
/** @typedef {import("../opened/command-runs.cjs").Run} Run */
/** @typedef {{ scope: string | undefined, serializer: import("vscode").WebviewPanelSerializer }} Serializer */
/** @typedef {(webview: import("vscode").Webview) => Promise<unknown>} ReadPageState */

/**
 * @param {object} parts
 * @param {(viewType: string, ...rest: any[]) => unknown} parts.createPanel  Opens a real panel
 * @param {import("../../surfaces.cjs").Surfaces} parts.surfaces
 * @param {import("../../generation.cjs").Generation} parts.generation
 * @param {import("../opened/command-runs.cjs").CommandRuns} parts.commandRuns
 * @param {ReadPageState} parts.readPageState
 * @param {import("../../../swap/kernel.cjs").Store} [parts.store]
 */
function createPanels(parts) {
  const { createPanel, surfaces, generation, commandRuns, readPageState, store = createStore() } = parts;
  const { closed, entries, openings, serializers } = store.state({
    name: "panels",
    create: () => ({
      closed: /** @type {WeakSet<Panel>} */ (new WeakSet()),
      entries: new Set(),
      openings: /** @type {WeakMap<Panel, { viewType: string, origin: Run | undefined }>} */ (new WeakMap()),
      /** By view type. */
      serializers: /** @type {Map<string, Serializer>} */ (new Map())
    })
  });
  const pageStates = store.state({
    name: "panels.pageStates",
    create: () => /** @type {WeakMap<Panel, unknown>} */ (new WeakMap())
  });
  const kept = createKeptResources({
    scopeOf: generation.currentScope,
    isGone: (/** @type {Panel} */ panel) => closed.has(panel),
    store,
    entries
  });
  const markClosed = store.delegating({
    name: "panels.closed",
    implementation: (/** @type {Panel} */ panel) => closed.add(panel)
  });

  /** @param {any[]} args  `window.createWebviewPanel`'s */
  function create(...args) {
    const [viewType, title, , options] = args;
    const panel = kept.claim({
      key: viewType,
      create() {
        const real = /** @type {Panel} */ (createPanel(.../** @type {[string]} */ (args)));
        openings.set(real, {
          viewType,
          origin: commandRuns.current()
        });
        real.onDidDispose?.(markClosed(real));
        return real;
      },
      adopt(real) {
        real.title = title;
        surfaces.hold(real);

        if (options) {
          surfaces.wrapHost(real).webview.options = options;
        }
      }
    });
    return surfaces.wrapHost(panel);
  }

  /** @param {{ viewType: string, serializer: Serializer["serializer"] }} parts */
  function remember({ viewType, serializer }) {
    serializers.set(viewType, {
      scope: generation.currentScope(),
      serializer
    });
  }

  /** @param {Panel} panel  One the new code did not create */
  function handOver(panel) {
    const opening = openings.get(panel);
    const isGone = !opening || closed.has(panel);
    if (isGone) {
      return;
    }

    const { viewType, origin } = opening;
    const isRerun =
      origin !== undefined &&
      commandRuns.rerun({
        origin
      }) !== undefined;
    const registered = serializers.get(viewType);
    const isLeft = isRerun || !registered;
    if (isLeft) {
      return;
    }

    kept.hold(panel);
    surfaces.hold(panel);
    generation.run({
      scope: registered.scope,
      task: () => registered.serializer.deserializeWebviewPanel(surfaces.wrapHost(panel), pageStates.get(panel))
    });
  }

  /** Asks the page of each panel a serializer may be handed for its state, which only the page holds. */
  async function readPageStates() {
    const asked = [...kept.unclaimed()].filter(panel => serializers.has(openings.get(panel)?.viewType ?? ""));
    await Promise.all(asked.map(async panel => pageStates.set(panel, await readPageState(panel.webview))));
  }

  /**
   * Hands each panel the new code did not create to it.
   * @returns {unknown[]} The errors thrown right away
   */
  function restore() {
    /** @type {unknown[]} */
    const errors = [];
    for (const panel of kept.unclaimed()) {
      try {
        handOver(panel);
      } catch (error) {
        errors.push(error);
      }
    }
    return errors;
  }

  /** @param {string} [scope]  The entrypoint whose generation ended, or every one */
  function release(scope) {
    kept.release(scope);
    for (const [viewType, registered] of serializers) {
      const isEnded = scope === undefined || registered.scope === scope;
      if (isEnded) {
        serializers.delete(viewType);
      }
    }
  }

  return {
    /** How many panels are open. */
    openCount: () => [...entries].filter(entry => !closed.has(Object(entry).resource)).length,
    create,
    remember,
    readPageStates,
    restore,
    release,
    dropAll: kept.dropAll
  };
}

module.exports = { createPanels };
