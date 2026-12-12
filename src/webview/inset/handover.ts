// What passes between a page and the one that replaces it
import type { Webview } from "vscode";
import * as z from "zod/mini";

import { createGuard } from "#lib/zod-guard.ts";
import { HOST_SWAP_MESSAGE } from "#shared/protocol.ts";

/** How long a page gets to say what state it keeps; one that never took the webview API says nothing. */
export const STATE_WAIT_MILLISECONDS = 200;

/** How long a new page gets to send its first message before the old one goes anyway. */
export const LOAD_WAIT_MILLISECONDS = 1500;

/** How long a page that has sent its first message gets to paint what it was answered. */
export const PAINT_WAIT_MILLISECONDS = 100;

/** How long a new webview that has its predecessor's picture gets to paint it, before the old one goes. */
export const SNAPSHOT_WAIT_MILLISECONDS = 300;

const handover = z.object({
  /** What `setState` kept. */
  state: z.optional(z.unknown()),
  /** The page as it looks, as HTML. */
  snapshot: z.optional(z.string())
});

/** What a page leaves to the one that replaces it. */
export type Handover = z.infer<typeof handover>;

const isStateAnswer = createGuard(z.object({ [HOST_SWAP_MESSAGE]: handover }));

/** The first message of `webview` that `accept` takes, or undefined after `milliseconds`. */
function firstMessage<Value>({
  webview,
  milliseconds,
  accept
}: {
  webview: Webview;
  milliseconds: number;
  accept(message: unknown): Value | undefined;
}) {
  return new Promise<Value | undefined>(resolve => {
    const timer = setTimeout(() => finish(undefined), milliseconds);
    const listening = webview.onDidReceiveMessage((message: unknown) => {
      const value = accept(message);
      if (value !== undefined) {
        finish(value);
      }
    });

    function finish(value: Value | undefined) {
      clearTimeout(timer);
      listening.dispose();
      resolve(value);
    }
  });
}

/** What the page in `webview` leaves behind; nothing when it does not answer. */
export async function askHandover(webview: Webview) {
  const answer = firstMessage({
    webview,
    milliseconds: STATE_WAIT_MILLISECONDS,
    accept: message => (isStateAnswer(message) ? message[HOST_SWAP_MESSAGE] : undefined)
  });
  void webview.postMessage({ [HOST_SWAP_MESSAGE]: false });
  const left: Handover = (await answer) ?? {};
  return left;
}

/**
 * Settles once the new inset in `webview` has something to show. With a picture of the old page that is as soon as its
 * shell painted; without one, once its page runs and has had a moment to paint, or after it stayed silent too long.
 */
export async function whenShown({ webview, hasSnapshot }: { webview: Webview; hasSnapshot: boolean }) {
  await firstMessage({
    webview,
    milliseconds: hasSnapshot ? SNAPSHOT_WAIT_MILLISECONDS : LOAD_WAIT_MILLISECONDS,
    accept: () => true
  });
  await new Promise(resolve => setTimeout(resolve, PAINT_WAIT_MILLISECONDS));
}
