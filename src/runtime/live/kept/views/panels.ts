// Webview panels, which stay open across generations with their pages. The new code gets the open one when it creates a
// panel of that view type; one it does not create is handed to it by the command that opened it, or its serializer.

import type { Webview, WebviewOptions, WebviewPanel, WebviewPanelOptions, WebviewPanelSerializer } from "vscode";

import type { Generation } from "#runtime/live/generation/generation.ts";
import { isWebviewPanel } from "#runtime/live/kept/api-guards.ts";
import type { Run } from "#runtime/live/kept/opened/command-runs.ts";
import type { CommandRuns } from "#runtime/live/kept/opened/command-runs.ts";
import type { Entry } from "#runtime/live/kept/resources.ts";
import { createKeptResources } from "#runtime/live/kept/resources.ts";
import type { Surfaces } from "#runtime/live/surfaces/surfaces.ts";
import { createStore } from "#runtime/swap/kernel.ts";
import type { Store } from "#runtime/swap/kernel.ts";

declare module "#runtime/swap/kept-states.ts" {
  interface KeptStates {
    panels: {
      closed: WeakSet<Panel>;
      entries: Set<Entry<Panel>>;
      openings: WeakMap<
        Panel,
        {
          viewType: string;
          origin: Run | undefined;
        }
      >;
      /** By view type. */
      serializers: Map<string, Serializer>;
    };
    "panels.pageStates": WeakMap<Panel, unknown>;
  }
}

type Panel = WebviewPanel;

interface Serializer {
  scope: string | undefined;
  serializer: WebviewPanelSerializer;
}
type ReadPageState = (webview: Webview) => Promise<unknown>;
/** `window.createWebviewPanel`'s parameters. */
type PanelArguments = [
  viewType: string,
  title: string,
  showOptions?: unknown,
  options?: WebviewPanelOptions & WebviewOptions
];

/** Keeps webview panels open over a swap and hands them to the new code. */
export function createPanels(parts: {
  /** Opens a real panel */
  createPanel(viewType: string, ...rest: unknown[]): unknown;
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
      closed: new WeakSet<Panel>(),
      entries: new Set<Entry<Panel>>(),
      openings: new WeakMap<
        Panel,
        {
          viewType: string;
          origin: Run | undefined;
        }
      >(),
      /** By view type. */
      serializers: new Map<string, Serializer>()
    })
  });
  const pageStates = store.state({
    name: "panels.pageStates",
    create: () => new WeakMap<Panel, unknown>()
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

  /** The panel as a generation gets it. */
  function hostOf(panel: Panel) {
    const host: unknown = surfaces.wrapHost(panel);
    if (!isWebviewPanel(host)) {
      throw new TypeError("No stand-in of the panel");
    }

    return host;
  }

  /**
   * The open panel of this view type that ended code left, or a new one.
   * @param args - `window.createWebviewPanel`'s
   */
  function create(...args: PanelArguments) {
    const [viewType, title, , options] = args;
    const panel = kept.claim({
      key: viewType,
      create() {
        const real = createPanel(...args);
        if (!isWebviewPanel(real)) {
          throw new TypeError(`No panel of ${viewType} was created`);
        }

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
          hostOf(real).webview.options = options;
        }
      }
    });
    return hostOf(panel);
  }

  function remember({ viewType, serializer }: { viewType: string; serializer: Serializer["serializer"] }) {
    serializers.set(viewType, {
      scope: generation.currentScope(),
      serializer
    });
  }

  /**
   * Gives a panel to the command that opened it, or to its serializer.
   * @param panel - One the new code did not create
   */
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
      task: () => registered.serializer.deserializeWebviewPanel(hostOf(panel), pageStates.get(panel))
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

  /**
   * Leaves the panels of ended code for the next generation.
   * @param scope - The entrypoint whose generation ended, or every one
   */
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
    openCount: () => [...entries].filter(entry => !closed.has(entry.resource)).length,
    create,
    remember,
    readPageStates,
    restore,
    release,
    dropAll: kept.dropAll
  };
}
