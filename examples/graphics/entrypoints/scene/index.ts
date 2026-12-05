import { defineWebviewViewProvider } from "vscode-svelte/entrypoint";
import { showPage } from "vscode-svelte/webview";

export default defineWebviewViewProvider({
  viewId: "graphics.scene",
  createProvider: ({ extensionUri }) => ({
    resolveWebviewView(view) {
      const shown = showPage({
        webview: view.webview,
        extensionUri,
        page: "scene"
      });
      view.onDidDispose(() => shown.dispose());
    }
  })
});
