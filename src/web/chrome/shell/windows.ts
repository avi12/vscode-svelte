// `chrome.windows`: an extension sees one window, its own
import { ChromeEvent } from "#web/core/event.ts";
import type { Disposal } from "#web/core/event.ts";
import type { EditorHost } from "#web/core/host.ts";

/** The id of the one window. */
export const WINDOW_ID = 1;
const WINDOW_ID_NONE = -1;
export const WINDOW_ID_CURRENT = -2;

/** `chrome.windows` for one generation. */
export function createWindows({
  disposal,
  host
}: {
  disposal: Disposal;
  host: Pick<EditorHost, "windowState" | "onDidChangeWindowState">;
}) {
  function current() {
    return {
      id: WINDOW_ID,
      focused: host.windowState().focused,
      type: "normal" as const
    };
  }

  return {
    WINDOW_ID_NONE,
    WINDOW_ID_CURRENT,
    async get(windowId: number) {
      const isUnknownWindow = windowId !== WINDOW_ID && windowId !== WINDOW_ID_CURRENT;
      if (isUnknownWindow) {
        throw new Error(`No window with id: ${windowId}.`);
      }

      return current();
    },
    async getCurrent() {
      return current();
    },
    async getLastFocused() {
      return current();
    },
    async getAll() {
      return [current()];
    },
    onFocusChanged: new ChromeEvent<[windowId: number]>({
      disposal,
      source(emit) {
        let { focused } = host.windowState();
        const subscription = host.onDidChangeWindowState(next => {
          if (next.focused !== focused) {
            ({ focused } = next);
            emit(focused ? WINDOW_ID : WINDOW_ID_NONE);
          }
        });
        return () => {
          subscription.dispose();
        };
      }
    })
  };
}
