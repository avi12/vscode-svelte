// Webview panels, which stay open across generations with their pages. The new code gets the open one when it creates a
// panel of that view type; one it does not create is handed to it by the command that opened it, or its serializer.

import type { WebviewPanel, WebviewPanelSerializer, Webview } from "vscode";

import type { Generation } from "#runtime/live/generation.ts";
import type { Run } from "#runtime/live/kept/opened/command-runs.ts";
import type { CommandRuns } from "#runtime/live/kept/opened/command-runs.ts";
import type { Entry } from "#runtime/live/kept/resources.ts";
import { createKeptResources } from "#runtime/live/kept/resources.ts";
import type { Surfaces } from "#runtime/live/surfaces.ts";
import { createStore } from "#runtime/swap/kernel.ts";
import type { Store } from "#runtime/swap/kernel.ts";

type Panel = WebviewPanel;

interface Serializer {
  scope: string | undefined;
  serializer: WebviewPanelSerializer;
}
type ReadPageState = (webview: Webview) => Promise<unknown>;

/**
 *
 */
export function createPanels(parts: {
  /** Opens a real panel */
  createPanel: (viewType: string, ...rest: any[]) => unknown;
  surfaces: Surfaces;
  generation: Generation;
  commandRuns: CommandRuns;
  readPageState: ReadPageState;
  store?: Store;
}) {
  const { createPanel, surfaces, generation, commandRuns, readPageState, store = createStore() } = parts;
  const { closed, entries, openings, serializers } = store.state({
    name: "panels",
    create: () => ({
      closed: new WeakSet() as WeakSet<Panel>,
      entries: new Set<Entry<Panel>>(),
      openings: new WeakMap() as WeakMap<
        Panel,
        {
          viewType: string;
          origin: Run | undefined;
        }
      >,
      /** By view type. */
      serializers: new Map() as Map<string, Serializer>
    })
  });
  const pageStates = store.state({
    name: "panels.pageStates",
    create: () => new WeakMap() as WeakMap<Panel, unknown>
  });
  const kept = createKeptResources({
    scopeOf: generation.currentScope,
    isGone: (panel: Panel) => closed.has(panel),
    store,
    entries
  });
  const markClosed = store.delegating({
    name: "panels.closed",
    implementation: (panel: Panel) => closed.add(panel)
  });

  /** @param args - `window.createWebviewPanel`'s */
  function create(...args: any[]) {
    const [viewType, title, , options] = args;
    const panel = kept.claim({
      key: viewType,
      create() {
        const real = createPanel(...(args as [string])) as Panel;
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

  function remember({ viewType, serializer }: { viewType: string; serializer: Serializer["serializer"] }) {
    serializers.set(viewType, {
      scope: generation.currentScope(),
      serializer
    });
  }

  /** @param panel - One the new code did not create */
  function handOver(panel: Panel) {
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
   * @returns The errors thrown right away
   */
  function restore() {
    const errors: unknown[] = [];
    for (const panel of kept.unclaimed()) {
      try {
        handOver(panel);
      } catch (error) {
        errors.push(error);
      }
    }
    return errors;
  }

  /** @param scope - The entrypoint whose generation ended, or every one */
  function release(scope?: string) {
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
