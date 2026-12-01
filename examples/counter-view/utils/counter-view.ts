import { Disposable } from "vscode";
import type { Uri, Webview, WebviewView, WebviewViewProvider } from "vscode";
import { showPage } from "vscode-svelte/webview";

import { MESSAGE } from "@/utils/messages.ts";
import { isPageMessage } from "@/utils/protocol.ts";
import type { HostMessage, PageMessage } from "@/utils/protocol.ts";

import type { Counter } from "./counter.ts";
import { COUNTER_PAGE } from "./ids.ts";

function sendCount({ webview, count }: { webview: Webview; count: number }) {
  const message: HostMessage = {
    type: MESSAGE.STATE,
    count
  };
  void webview.postMessage(message);
}

function answer({ message, counter, webview }: { message: PageMessage; counter: Counter; webview: Webview }) {
  switch (message.type) {
    case MESSAGE.REQUEST_STATE:
      sendCount({
        webview,
        count: counter.count
      });
      return;
    case MESSAGE.INCREMENT:
      counter.add(message.by);
      return;
    case MESSAGE.RESET:
      counter.reset();
      return;
  }
}

/**
 * Shows the counter page in a webview view and answers it from `counter`. After a host swap the loader resolves the
 * same view again with the new code; the page HTML is unchanged, so the page and its Svelte state stay as they are.
 */
export function createCounterView({ extensionUri, counter }: { extensionUri: Uri; counter: Counter }) {
  return {
    resolveWebviewView(view: WebviewView) {
      const { webview } = view;
      const subscriptions = Disposable.from(
        showPage({
          webview,
          extensionUri,
          page: COUNTER_PAGE,
          isMessage: isPageMessage,
          onMessage: message =>
            answer({
              message,
              counter,
              webview
            })
        }),
        counter.onDidChange(count =>
          sendCount({
            webview,
            count
          })
        )
      );
      view.onDidDispose(() => subscriptions.dispose());
    }
  } satisfies WebviewViewProvider;
}
