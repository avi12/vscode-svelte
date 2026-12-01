import type { Uri, WebviewView, WebviewViewProvider } from "vscode";
import { showPage } from "vscode-svelte/webview";

import { isPageMessage } from "@/utils/protocol.ts";

import { SWATCHES_PAGE } from "./ids.ts";
import { revealColor } from "./theme-file.ts";

/**
 * Shows the swatches page in a webview view. The page follows the theme by itself: VS Code rewrites its `--vscode-*`
 * variables on every theme change, so the host only answers its requests to edit a color.
 */
export function createSwatchesView({ extensionUri, themeFile }: { extensionUri: Uri; themeFile: Uri }) {
  return {
    resolveWebviewView(view: WebviewView) {
      // The webview's disposal ends the page's message listener too
      showPage({
        webview: view.webview,
        extensionUri,
        page: SWATCHES_PAGE,
        isMessage: isPageMessage,
        onMessage(message) {
          void revealColor({
            themeFile,
            colorId: message.colorId
          });
        }
      });
    }
  } satisfies WebviewViewProvider;
}
