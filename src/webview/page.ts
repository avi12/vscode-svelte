import * as z from "zod/mini";

import { createGuard } from "#lib/zod-guard.ts";
import { HOST_SWAP_MESSAGE, PUBLIC_BASE_META } from "#shared/protocol.ts";
import { PREVIEW_ATTRIBUTE } from "#shared/vite/preview.ts";
import { publicHref } from "#shared/vite/public-url.ts";

import { routeCommandLinks } from "./command-links.ts";
import { watchDeclaredSources } from "./page/dev-sources.ts";
import { joinInset, takeSnapshot } from "./page/inset-view.ts";

export { keep, keepCanvas, placeCanvas, release, renderLoop, startWorker } from "./page/keep.ts";
export type { Keeping, Looping } from "./page/keep.ts";

const isHostSwap = createGuard(z.object({ [HOST_SWAP_MESSAGE]: z.literal(true) }));
const isStateRequest = createGuard(z.object({ [HOST_SWAP_MESSAGE]: z.literal(false) }));

/** VS Code's webview API: the way to the host, and the state VS Code keeps for the page. */
export interface WebviewApi {
  postMessage(message: unknown): void;
  /** What `setState` last kept, as untyped data. */
  getState(): unknown;
  setState<State>(state: State): State;
}

/** Defined by VS Code in every webview page; it hands out the API once per page. */
declare function acquireVsCodeApi(): WebviewApi;

/** The page's end of the connection to the extension host. */
export interface HostLink<Outgoing, Incoming> {
  post(message: Outgoing): void;
  /** Calls `listener` with each message from the host that passes the link's guard; returns what stops it. */
  onMessage(listener: (message: Incoming) => void): () => void;
  /** Calls `callback` after each host swap; see {@link onHostSwap}. */
  onHostSwap(callback: () => void): () => void;
}

/** The host messages a page listens to. */
export interface HostMessages<Message> {
  /** Guards what the host sends: a message crossing the webview boundary is untyped data. */
  isMessage(value: unknown): value is Message;
  onMessage(message: Message): void;
}

/** Where the page keeps its API: a module evaluated anew, as after the pages' server starts anew, finds it there. */
const API_KEY: unique symbol = Symbol.for("vscode-svelte.webview-api");

/**
 * The URL of a file of the extension's `public` folder, in development and in the built page alike. A stylesheet
 * needs no call: Vite rewrites its `url("/<file>")`.
 */
export function publicUrl(file: string) {
  const base = document.querySelector(`meta[name="${PUBLIC_BASE_META}"]`)?.getAttribute("content");
  if (!base) {
    throw new Error("The page's shell names no public files; make it with `pageHtml` from `vscode-svelte/webview`");
  }

  return publicHref({
    base,
    file
  });
}

/**
 * VS Code's webview API. VS Code refuses a second `acquireVsCodeApi()`, so page code calls this instead, and shares
 * the one with every link and with `vscode-svelte/window`.
 */
export function getWebviewApi() {
  const kept: typeof globalThis & { [API_KEY]?: WebviewApi } = globalThis;
  if (kept[API_KEY]) {
    return kept[API_KEY];
  }

  const api = acquireVsCodeApi();
  kept[API_KEY] = api;
  routeCommandLinks(message => api.postMessage(message));
  watchDeclaredSources();
  joinInset(api);
  // A dev swap that hands this panel to a serializer asks for the state only the page holds
  onHostMessage({
    isMessage: isStateRequest,
    onMessage() {
      const snapshot = takeSnapshot();
      const answer = {
        state: api.getState(),
        ...(snapshot !== undefined && {
          snapshot
        })
      };
      api.postMessage({ [HOST_SWAP_MESSAGE]: answer });
    }
  });
  return api;
}

/** Listens to the page's messages that pass `isMessage`; returns the function that stops listening. */
export function onHostMessage<Message>({ isMessage, onMessage }: HostMessages<Message>) {
  function receive(event: Event) {
    if (!(event instanceof MessageEvent)) {
      return;
    }

    const message: unknown = event.data;
    if (!isMessage(message)) {
      return;
    }

    onMessage(message);
  }

  window.addEventListener("message", receive);
  return () => window.removeEventListener("message", receive);
}

/**
 * Calls `callback` whenever the extension host was swapped for new code and has re-resolved this page's view, so
 * the page can send its "ready" or state request again; returns the function that stops listening.
 */
export function onHostSwap(callback: () => void) {
  return onHostMessage({
    isMessage: isHostSwap,
    onMessage: callback
  });
}

/** A page that only sends: no host message passes. */
function isNothing(_value: unknown): _value is never {
  return false;
}

/** Links a page that only sends to its host. */
export function linkToHost<Outgoing>(): HostLink<Outgoing, never>;
/** Links a page to its host; only messages that pass `isMessage` reach its listeners. */
export function linkToHost<Outgoing, Incoming>(
  isMessage: (value: unknown) => value is Incoming
): HostLink<Outgoing, Incoming>;
export function linkToHost<Outgoing, Incoming>(isMessage: (value: unknown) => value is Incoming = isNothing) {
  return {
    post: message => getWebviewApi().postMessage(message),
    onMessage: listener =>
      onHostMessage({
        isMessage,
        onMessage: listener
      }),
    onHostSwap: callback => onHostSwap(callback)
  } satisfies HostLink<Outgoing, Incoming>;
}

/** Takes away the shell's preview, once the page shows what it stood for. */
export function removePreview() {
  document.querySelector(`[${PREVIEW_ATTRIBUTE}]`)?.remove();
}
