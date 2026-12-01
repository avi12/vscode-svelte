import type { Uri, WebviewView, WebviewViewProvider } from "vscode";
import { showPage } from "vscode-svelte/webview";

import { COMMAND, CONTROLS_PAGE } from "./ids.ts";

/** Shows the controls page and names everything it may ask of VS Code; the rest is refused. */
export function createControlsView(extensionUri: Uri) {
  return {
    resolveWebviewView({ webview, onDidDispose }: WebviewView) {
      showPage({
        webview,
        extensionUri,
        page: CONTROLS_PAGE,
        onDidDispose,
        allow: {
          methods: [
            "window.showQuickPick",
            "window.showInputBox",
            "window.showInformationMessage",
            "window.showOpenDialog",
            "window.withProgress",
            "env.clipboard.writeText",
            "env.openExternal"
          ],
          commands: [COMMAND.GREET]
        }
      });
    }
  } satisfies WebviewViewProvider;
}
