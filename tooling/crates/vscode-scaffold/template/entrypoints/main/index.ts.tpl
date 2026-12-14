import { commands, window } from "vscode";
import type { ExtensionContext } from "vscode";
import { defineBackground } from "vscode-svelte/entrypoints";
import { showPage } from "vscode-svelte/webview";

function activate(context: ExtensionContext) {
  context.subscriptions.push(
    window.registerWebviewViewProvider("__ID__.main", {
      resolveWebviewView(view) {
        const subscription = showPage({
          webview: view.webview,
          extensionUri: context.extensionUri,
          page: "main"
        });
        view.onDidDispose(() => subscription.dispose());
      }
    }),
    commands.registerCommand("__ID__.hello", () => window.showInformationMessage("Hello from __TITLE__"))
  );
}

export default defineBackground({ main: activate });
