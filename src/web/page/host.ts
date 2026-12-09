import { HttpMethod } from "#web/core/http-method.ts";
// The page's way to the extension host: VS Code's webview API in a webview, HTTP in a device page
import { getWebviewApi } from "#webview/page.ts";

import { decodeMessage, DevicePath, encodeMessage } from "./wire.ts";

/** Messages to and from the extension host. */
export interface PageHost {
  postMessage(message: unknown): void;
  onMessage(listener: (message: unknown) => void): void;
}

let host: PageHost | undefined;

function webviewHost() {
  return {
    postMessage: message => getWebviewApi().postMessage(message),
    onMessage: listener => window.addEventListener("message", ({ data }) => listener(data))
  } satisfies PageHost;
}

function devicePageHost() {
  const listeners = new Set<Parameters<PageHost["onMessage"]>[0]>();
  const events = new EventSource(new URL(DevicePath.EVENTS, location.href));
  const opened = Promise.withResolvers<unknown>();
  events.addEventListener("open", opened.resolve);
  events.addEventListener("message", ({ data }) => {
    const message = decodeMessage(String(data));
    for (const listener of listeners) {
      listener(message);
    }
  });
  // One after another, so they arrive in order; the first once the answers have a way back
  let sending: Promise<unknown> = opened.promise;
  return {
    postMessage(message) {
      const body = encodeMessage(message);
      function send() {
        return fetch(new URL(DevicePath.MESSAGES, location.href), {
          method: HttpMethod.POST,
          headers: {
            "Content-Type": "application/json"
          },
          body
        });
      }

      sending = sending.then(send, send);
    },
    onMessage(listener) {
      listeners.add(listener);
    }
  } satisfies PageHost;
}

/**
 * The extension host of this page, the same in a webview and in a device page.
 * @example
 * connectHost().postMessage({ photo });
 */
export function connectHost() {
  host ??= "acquireVsCodeApi" in globalThis ? webviewHost() : devicePageHost();
  return host;
}
