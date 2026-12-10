// An extension host restart leaves the panels the extension opened as dead tabs, which the new host cannot reach:
// the loader remembers their view types and closes the tabs left behind

import { createStore } from "#runtime/swap/kernel.ts";
import type { Store } from "#runtime/swap/kernel.ts";

declare module "#runtime/swap/kept-states.ts" {
  interface KeptStates {
    orphanPanels: {
      opened: Set<string>;
      leftBehind: Tab[];
      restored: Set<string>;
    };
  }
}

/** Where the view types of the opened panels are kept, in the workspace's state. */
const STATE_KEY = "vscodeSvelte.panelViewTypes";
/** What VS Code puts before a panel's view type in its tab. */
const TAB_PREFIX = "mainThreadWebview-";

interface Tab {
  input: unknown;
}
/** What this uses of `vscode.window`. */
export interface PanelWindow {
  /** Opens a panel. */
  createWebviewPanel(viewType: string, ...rest: unknown[]): unknown;
  /** Restores panels. */
  registerWebviewPanelSerializer(viewType: string, serializer: unknown): unknown;
  /** The open tabs. */
  tabGroups: {
    all: readonly { tabs: readonly Tab[] }[];
    close?(...args: unknown[]): unknown;
  };
}

function viewTypeOf(input: unknown) {
  const isWebview = typeof input === "object" && input !== null && "viewType" in input;
  return isWebview ? String(input.viewType).replace(TAB_PREFIX, "") : undefined;
}

/** Takes note of the tabs there before the extension runs; call `close` once its entrypoints have started. */
export function createOrphanPanels({
  window,
  state,
  store = createStore()
}: {
  /** The real `vscode.window`. */
  window: Partial<PanelWindow>;
  state:
    | {
        get(key: string): unknown;
        update(key: string, value: string[]): unknown;
      }
    | undefined;
  store?: Store;
}) {
  const { opened, leftBehind, restored } = store.state({
    name: "orphanPanels",
    create() {
      const kept = state?.get(STATE_KEY);
      return {
        opened: new Set(Array.isArray(kept) ? kept.map(String) : []),
        leftBehind: window.tabGroups?.all.flatMap(group => group.tabs) ?? [],
        /** Restored by VS Code through their serializer, so not dead. */
        restored: new Set<string>()
      };
    }
  });
  return {
    /** The members of `window` that take note of view types. */
    overrides: store.escape({
      prefix: "orphanPanels",
      functions: {
        createWebviewPanel(viewType: string, ...rest: unknown[]) {
          if (!opened.has(viewType)) {
            opened.add(viewType);
            state?.update(STATE_KEY, [...opened]);
          }

          return window.createWebviewPanel?.(viewType, ...rest);
        },
        registerWebviewPanelSerializer(viewType: string, serializer: unknown) {
          restored.add(viewType);
          return window.registerWebviewPanelSerializer?.(viewType, serializer);
        }
      }
    }),
    /** Closes the dead tabs, of the panels this extension opened before that no serializer restores. */
    async close() {
      const dead = leftBehind.filter(({ input }) => {
        const viewType = viewTypeOf(input);
        return viewType !== undefined && opened.has(viewType) && !restored.has(viewType);
      });
      if (dead.length > 0) {
        await window.tabGroups?.close?.(dead);
      }
    }
  };
}
