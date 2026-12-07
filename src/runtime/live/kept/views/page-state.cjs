// @ts-check
// A webview page's `setState` value lives in the page, so a panel handed to a serializer on a swap asks the page for
// it: the host posts the swap message's key with `false`, and `vscode-svelte/page` answers with the state under it.
"use strict";

/** How long a page that does not answer, one without `vscode-svelte/page`, holds the swap up. */
const ANSWER_WAIT_MS = 500;

/**
 * @param {string} swapMessage  The key of the question and of its answer
 * @returns {(webview: import("vscode").Webview) => Promise<unknown>} The page's state, or `undefined` when it gives none
 */
function createPageStateReader(swapMessage) {
  return webview =>
    new Promise(resolve => {
      const subscription = webview.onDidReceiveMessage((/** @type {any} */ message) => {
        const answer = message?.[swapMessage];
        if (answer) {
          finish(answer.state);
        }
      });
      const timer = setTimeout(() => finish(undefined), ANSWER_WAIT_MS);

      /** @param {unknown} state */
      function finish(state) {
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

module.exports = { createPageStateReader };
