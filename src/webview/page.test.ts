import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";

import { HOST_SWAP_MESSAGE } from "#shared/protocol.ts";

import { getWebviewApi, linkToHost, onHostMessage, onHostSwap, publicUrl } from "./page.ts";

/** The globals, where VS Code defines a page's window and webview API. */
const GLOBALS: Record<string, unknown> = globalThis;

/** Stands an event target in for the page's window, where the host's messages arrive, for the rest of the test. */
function useWindow(context: TestContext) {
  GLOBALS["window"] = new EventTarget();
  context.after(() => delete GLOBALS["window"]);
}

function post(data: unknown) {
  window.dispatchEvent(new MessageEvent("message", { data }));
}

test("only the host swap message calls back, until listening stops", context => {
  useWindow(context);
  let swaps = 0;
  const stop = onHostSwap(() => swaps++);

  post({ [HOST_SWAP_MESSAGE]: true });
  assert.equal(swaps, 1);

  for (const data of [{ [HOST_SWAP_MESSAGE]: false }, { type: "ready" }, HOST_SWAP_MESSAGE, null]) {
    post(data);
  }
  assert.equal(swaps, 1);

  stop();
  post({ [HOST_SWAP_MESSAGE]: true });
  assert.equal(swaps, 1);
});

function isNumber(value: unknown): value is number {
  return typeof value === "number";
}

test("a host message reaches the listener only when it passes the guard", context => {
  useWindow(context);
  const received: number[] = [];
  const stop = onHostMessage({
    isMessage: isNumber,
    onMessage: message => received.push(message)
  });
  post(1);
  post("2");
  stop();
  post(3);
  assert.deepEqual(received, [1]);
});

test("every link posts through the one webview API VS Code hands out", context => {
  useWindow(context);
  const posted: unknown[] = [];
  let acquired = 0;
  GLOBALS["acquireVsCodeApi"] = () => {
    acquired++;
    return {
      postMessage: (message: unknown) => posted.push(message),
      getState: () => "kept"
    };
  };
  linkToHost<string>().post("a");
  linkToHost<string, number>(isNumber).post("b");
  assert.deepEqual(posted, ["a", "b"]);
  getWebviewApi().postMessage("c");
  assert.deepEqual(posted, ["a", "b", "c"]);
  assert.equal(acquired, 1);

  post({ [HOST_SWAP_MESSAGE]: false });
  assert.deepEqual(posted.at(-1), {
    [HOST_SWAP_MESSAGE]: {
      state: "kept"
    }
  });
});

test("a public file resolves against the URL the page's shell names", context => {
  let content = "https://example.test/out/pages/";
  GLOBALS["document"] = { querySelector: () => ({ getAttribute: () => content }) };
  context.after(() => delete GLOBALS["document"]);
  assert.equal(publicUrl("/icons/a#1.svg"), "https://example.test/out/pages/icons/a%231.svg");
  content = "";
  assert.throws(() => publicUrl("logo.svg"), /pageHtml/);
});
