import assert from "node:assert/strict";
import { test } from "node:test";

import type * as vscode from "vscode";

import { createLiveApi } from "#runtime/live-api.cjs";

import { createEventEmitter, createFakeVscode, DISPOSE_FAILURE, FAILING_ITEM } from "./fake-vscode.ts";

const SWAP_MESSAGE = "liveSwap";
const PAGE_SHELL = "<!doctype html><div id=app></div>";
const VIEW_TYPE = "sample.view";
const VIEW_TITLE = "Sample";

function setUp() {
  const fake = createFakeVscode();
  const live = createLiveApi({
    vscode: fake.module,
    swapMessage: SWAP_MESSAGE,
    reloadMarker: "<!--reload "
  });
  return {
    fake,
    live,
    api: live.api
  };
}

/** A generation's provider: loads the page shell and records the messages the page sends. */
function pageProvider(received: unknown[] = []) {
  return {
    resolutions: 0,
    resolveWebviewView(view: vscode.WebviewView) {
      this.resolutions++;
      view.webview.html = PAGE_SHELL;
      view.title = VIEW_TITLE;
      view.webview.onDidReceiveMessage(message => received.push(message));
    }
  };
}

test("disposes what a generation created, newest first, freeing it for the next", async () => {
  const { fake, live, api } = setUp();
  api.window.createStatusBarItem("first");
  api.commands.registerCommand("sample.run", () => "first run");
  api.window.createStatusBarItem("second");
  api.window.tabGroups.onDidChangeTabs(() => {});

  assert.deepEqual(live.disposeGeneration(), []);
  assert.deepEqual(fake.disposals, ["second", "first"]);
  assert.equal(fake.tabsChanged.listenerCount, 0);
  api.commands.registerCommand("sample.run", () => "second run");
  assert.equal(await api.commands.executeCommand("sample.run"), "second run");
});

test("a throwing dispose does not stop the rest and is returned", () => {
  const { fake, live, api } = setUp();
  api.window.createStatusBarItem("first");
  api.window.createStatusBarItem(FAILING_ITEM);
  api.window.createStatusBarItem("third");

  const errors = live.disposeGeneration();
  assert.equal(errors.length, 1);
  assert.equal(errors[0], DISPOSE_FAILURE);
  assert.deepEqual(fake.disposals, ["third", FAILING_ITEM, "first"]);
});

test("a kept view is re-resolved by the new provider without reloading its page", async () => {
  const { fake, live, api } = setUp();
  const firstMessages: unknown[] = [];
  api.window.registerWebviewViewProvider(VIEW_TYPE, pageProvider(firstMessages));
  const view = await fake.showView(VIEW_TYPE);
  view.webview.receive("hello");

  live.disposeGeneration();
  const secondMessages: unknown[] = [];
  const second = pageProvider(secondMessages);
  // The fake throws on a second real registration of the view type
  api.window.registerWebviewViewProvider(VIEW_TYPE, second);
  assert.deepEqual(await live.adoptViews(), []);
  view.webview.receive("again");

  assert.deepEqual(firstMessages, ["hello"]);
  assert.deepEqual(secondMessages, ["again"]);
  assert.equal(view.webview.messageListeners, 1);
  assert.equal(view.webview.htmlLoads, 1);
  assert.equal(view.title, VIEW_TITLE);
  assert.deepEqual(view.webview.posted, [{ [SWAP_MESSAGE]: true }]);

  await live.adoptViews();
  assert.equal(second.resolutions, 1);
  assert.equal(view.webview.posted.length, 1);

  live.dispose();
  assert.equal(fake.providers.size, 0);
});

test("a new provider setting the same HTML leaves a page that reloaded itself as it is", async () => {
  const { fake, live, api } = setUp();
  api.window.registerWebviewViewProvider(VIEW_TYPE, pageProvider());
  const view = await fake.showView(VIEW_TYPE);
  const reloaded = `${PAGE_SHELL}<!--reload 1-->`;
  view.webview.html = reloaded;

  live.disposeGeneration();
  const second = pageProvider();
  api.window.registerWebviewViewProvider(VIEW_TYPE, second);
  assert.deepEqual(await live.adoptViews(), []);
  assert.equal(second.resolutions, 1);
  assert.equal(view.webview.html, reloaded);
});

test("a view resolved while no provider is registered waits for adoptViews", async () => {
  const { fake, live, api } = setUp();
  api.window.registerWebviewViewProvider(VIEW_TYPE, pageProvider());
  live.disposeGeneration();
  const view = await fake.showView(VIEW_TYPE);
  assert.equal(view.webview.htmlLoads, 0);

  api.window.registerWebviewViewProvider(VIEW_TYPE, pageProvider());
  await live.adoptViews();
  assert.equal(view.webview.htmlLoads, 1);
  assert.deepEqual(view.webview.posted, [{ [SWAP_MESSAGE]: true }]);

  view.close();
  live.disposeGeneration();
  const afterClose = pageProvider();
  api.window.registerWebviewViewProvider(VIEW_TYPE, afterClose);
  await live.adoptViews();
  assert.equal(afterClose.resolutions, 0);
});

test("an old generation's binding does not unbind a newer provider", async () => {
  const { fake, api } = setUp();
  const oldBinding = api.window.registerWebviewViewProvider(VIEW_TYPE, pageProvider());
  const newer = pageProvider();
  api.window.registerWebviewViewProvider(VIEW_TYPE, newer);
  oldBinding.dispose();

  await fake.showView(VIEW_TYPE);
  assert.equal(newer.resolutions, 1);
});

test("an output channel and its log survive swaps until the live API is disposed", () => {
  const { fake, live, api } = setUp();
  const channel = api.window.createOutputChannel("Sample");
  channel.appendLine("before");
  channel.dispose();
  live.disposeGeneration();
  const again = api.window.createOutputChannel("Sample");
  again.appendLine("after");

  assert.equal(again, channel);
  assert.equal(fake.channels.length, 1);
  assert.deepEqual(fake.channels[0]?.lines, ["before", "after"]);
  assert.equal(fake.channels[0]?.disposed, false);
  live.dispose();
  assert.equal(fake.channels[0]?.disposed, true);
});

test("a theme listener moves to the new generation without duplicates", () => {
  const { fake, live, api } = setUp();
  const calls: string[] = [];
  api.window.onDidChangeActiveColorTheme(() => calls.push("first"));
  live.disposeGeneration();
  api.window.onDidChangeActiveColorTheme(() => calls.push("second"));

  fake.themeChanged.fire({});
  assert.deepEqual(calls, ["second"]);
  assert.equal(fake.themeChanged.listenerCount, 1);
});

test("classes, enums and version pass through; namespaces are cached; default is the API", () => {
  const { fake, api } = setUp();
  assert.equal(api.default, api);
  assert.ok("default" in api && "window" in api);
  assert.equal(api.window, api.window);
  assert.equal(api.version, fake.module.version);
  assert.equal(api.EventEmitter, fake.module.EventEmitter);
  assert.ok(new api.EventEmitter() instanceof fake.module.EventEmitter);
  assert.equal(api.Uri.file("/sample").fsPath, "/sample");
  assert.equal(api.ViewColumn, fake.module.ViewColumn);
  assert.equal(api.ViewColumn.One, fake.module.ViewColumn.One);
});

test("listeners on the context's events move to the new generation", () => {
  const { live } = setUp();
  const secretsChanged = createEventEmitter<unknown>();
  const accessChanged = createEventEmitter<unknown>();
  const context = Object.freeze({
    subscriptions: [],
    secrets: new (class {
      readonly onDidChange = secretsChanged.event;
    })(),
    languageModelAccessInformation: {
      get onDidChange() {
        return accessChanged.event;
      }
    }
  });
  const wrapped = live.wrapContext({ context });
  wrapped.secrets.onDidChange(() => {});
  wrapped.languageModelAccessInformation.onDidChange(() => {});
  assert.equal(wrapped.subscriptions, context.subscriptions);

  live.disposeGeneration();
  assert.equal(secretsChanged.listenerCount, 0);
  assert.equal(accessChanged.listenerCount, 0);
});
