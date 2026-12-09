// A webview page's `setState` value lives in the page, so a panel handed to a serializer on a swap asks the page for
// it: the host posts the swap message's key with `false`, and `vscode-svelte/page` answers with the state under it.

import type { Webview } from "vscode";

import { membersOf } from "#runtime/live/kept/api-guards.ts";

/** How long a page that does not answer, one without `vscode-svelte/page`, holds the swap up. */
const ANSWER_WAIT_MS = 500;

/**
 * Makes the function that asks a page for its state.
 * @param swapMessage - The key of the question and of its answer
 * @returns Answers the page's state, or `undefined` when it gives none
 */
export function createPageStateReader(swapMessage: string) {
  return (webview: Webview) =>
    new Promise<unknown>(resolve => {
      const subscription = webview.onDidReceiveMessage((message: unknown) => {
        const answer = membersOf(message)[swapMessage];
        if (answer) {
          finish(membersOf(answer)["state"]);
        }
      });
      const timer = setTimeout(() => finish(undefined), ANSWER_WAIT_MS);

      function finish(state: unknown) {
        clearTimeout(timer);
        subscription.dispose();
        resolve(state);
      }

      // A hidden page that is not retained is gone, so nothing would answer
      Promise.resolve(webview.postMessage({ [swapMessage]: false })).then(
        isDelivered => {
          if (!isDelivered) {
            finish(undefined);
          }
        },
        () => finish(undefined)
      );
    });
}
