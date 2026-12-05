// `chrome.sidePanel.open` as showing a contributed webview view, such as one in the secondary side bar
import type { EditorHost } from "#web/core/host.ts";

import { WINDOW_ID, WINDOW_ID_CURRENT } from "./windows.ts";

/** `chrome.sidePanel` for the configured view. */
export function createSidePanel({
  host,
  viewId
}: {
  host: Pick<EditorHost, "executeCommand">;
  viewId: string | undefined;
}) {
  return {
    async open({ windowId = WINDOW_ID_CURRENT }: { windowId?: number } = {}) {
      if (viewId === undefined) {
        throw new Error("chrome.sidePanel.open: name the view in the `sidePanel` option");
      }

      const isUnknownWindow = windowId !== WINDOW_ID && windowId !== WINDOW_ID_CURRENT;
      if (isUnknownWindow) {
        throw new Error(`No window with id: ${windowId}.`);
      }

      await host.executeCommand({
        command: `${viewId}.focus`,
        args: []
      });
    }
  };
}
