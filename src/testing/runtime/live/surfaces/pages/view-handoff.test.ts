import assert from "node:assert/strict";
import { test } from "node:test";

import type * as vscode from "vscode";

import { createLiveApi } from "#runtime/live-api.cjs";
import { createFakeVscode } from "#testing/runtime/fake-vscode.ts";

const SWAP_MESSAGE = "liveSwap";
const VIEW_TYPE = "sample.view";

function loaderOn(fake: ReturnType<typeof createFakeVscode>) {
  return createLiveApi({
    vscode: fake.module,
    swapMessage: SWAP_MESSAGE
  });
}

function pageProvider(received: unknown[]) {
  return {
    resolutions: 0,
    resolveWebviewView(view: vscode.WebviewView) {
      this.resolutions++;
      view.webview.html = "<div id=app></div>";
      view.webview.onDidReceiveMessage(message => received.push(message));
    }
  };
}

test("a renamed extension's loader takes the open views of the one before it without a second registration", async () => {
  const fake = createFakeVscode();
  const before = loaderOn(fake);
  const firstMessages: unknown[] = [];
  before.api.window.registerWebviewViewProvider(VIEW_TYPE, pageProvider(firstMessages));
  const view = await fake.showView(VIEW_TYPE);
  view.webview.receive("hello");

  const { errors, openPages } = before.releaseRegistrations();
  assert.deepEqual(errors, []);
  // The view travels with the registration, so nothing stays behind to reload
  assert.equal(openPages, 0);
  assert.equal(fake.providers.size, 1);

  const after = loaderOn(fake);
  const secondMessages: unknown[] = [];
  const second = pageProvider(secondMessages);
  // The fake throws on a second real registration of the view type
  after.api.window.registerWebviewViewProvider(VIEW_TYPE, second);
  assert.deepEqual(await after.adoptViews(), []);
  view.webview.receive("again");

  assert.equal(second.resolutions, 1);
  assert.deepEqual(firstMessages, ["hello"]);
  assert.deepEqual(secondMessages, ["again"]);
  assert.equal(view.webview.htmlLoads, 1);
  assert.deepEqual(view.webview.posted, [{ [SWAP_MESSAGE]: true }]);

  // A view shown from now on is resolved by the successor's provider, through the one registration
  assert.equal(fake.providers.size, 1);
});

test("the registration a loader handed over is disposed once, by the loader that holds it", async () => {
  const fake = createFakeVscode();
  const before = loaderOn(fake);
  before.api.window.registerWebviewViewProvider(VIEW_TYPE, pageProvider([]));
  await fake.showView(VIEW_TYPE);
  before.releaseRegistrations();

  const after = loaderOn(fake);
  after.api.window.registerWebviewViewProvider(VIEW_TYPE, pageProvider([]));
  await after.adoptViews();

  // The old loader ending takes nothing the new one holds
  assert.deepEqual(before.dispose(), []);
  assert.equal(fake.providers.size, 1);
  assert.deepEqual(after.dispose(), []);
  assert.equal(fake.providers.size, 0);
});

test("a view type the successor does not register keeps its page and its registration until the successor ends", async () => {
  const fake = createFakeVscode();
  const before = loaderOn(fake);
  before.api.window.registerWebviewViewProvider(VIEW_TYPE, pageProvider([]));
  const view = await fake.showView(VIEW_TYPE);
  before.releaseRegistrations();

  const after = loaderOn(fake);
  assert.deepEqual(await after.adoptViews(), []);
  assert.equal(view.webview.htmlLoads, 1);
  assert.equal(fake.providers.size, 1);
});
