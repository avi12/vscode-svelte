import { Disposable, Uri, workspace } from "vscode";
import type { ExtensionContext, Webview, WebviewView, WebviewViewProvider } from "vscode";
import { showPage } from "vscode-svelte/webview";

import { RADAR_PAGE, REFRESH_COMMAND } from "./ids.ts";
import { latestRepository, onRepository } from "./latest.ts";
import { MESSAGE } from "./messages.ts";
import { isPageMessage } from "./protocol.ts";
import type { HostMessage, Repository } from "./protocol.ts";

function send({ webview, repository }: { webview: Webview; repository: Repository | undefined }) {
  const message: HostMessage = {
    type: MESSAGE.STATE,
    repository
  };
  void webview.postMessage(message);
}

/** Shows the radar page, whose first paint is a template the host reads from its own folder. */
export function createRadarView({ extensionUri }: ExtensionContext) {
  return {
    async resolveWebviewView(view: WebviewView) {
      const { webview } = view;
      const template = await workspace.fs.readFile(Uri.joinPath(extensionUri, "templates", "loading.html"));
      const subscriptions = Disposable.from(
        showPage({
          webview,
          extensionUri,
          page: RADAR_PAGE,
          preview: new TextDecoder().decode(template),
          // The strict policy plus the one host the page loads an image from
          csp: {
            img: ["https://avatars.githubusercontent.com"]
          },
          // Lets the page's `command:` link run this command and no other
          options: {
            enableCommandUris: [REFRESH_COMMAND]
          },
          isMessage: isPageMessage,
          onMessage: () =>
            send({
              webview,
              repository: latestRepository()
            })
        }),
        onRepository(repository =>
          send({
            webview,
            repository
          })
        )
      );
      view.onDidDispose(() => subscriptions.dispose());
    }
  } satisfies WebviewViewProvider;
}
