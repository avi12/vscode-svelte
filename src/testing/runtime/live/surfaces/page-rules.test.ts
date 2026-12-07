// A host swap that changes a page's policy or options applies them to the webview that is open

import assert from "node:assert/strict";
import { test } from "node:test";

import type * as vscode from "vscode";

import { createLiveApi } from "#runtime/live-api.cjs";
import { createStore } from "#runtime/swap/kernel.cjs";
import { DEV_ORIGIN_GLOBAL } from "#shared/protocol.ts";
import { createFakeVscode } from "#testing/runtime/fake-vscode.ts";
import { fakeUri } from "#testing/window/fake-uri.ts";
import { useFakeVscode } from "#testing/window/fake-vscode-module.ts";
import type { PageCsp, PageOptions } from "#webview/webview.ts";

useFakeVscode();
const { showPage } = await import("#webview/webview.ts");

const VIEW_TYPE = "sample.view";

interface Version {
  csp?: PageCsp;
  options?: PageOptions;
}

function provider(version: Version) {
  return {
    resolveWebviewView({ webview }: vscode.WebviewView) {
      showPage({
        webview,
        extensionUri: fakeUri({ filePath: "/extension" }),
        page: "counter",
        ...version
      });
    }
  };
}

test("a swap loads a new document only when the policy or the options changed", async context => {
  const globals: Record<string, unknown> = globalThis;
  globals[DEV_ORIGIN_GLOBAL] = "http://localhost:5000";
  context.after(() => delete globals[DEV_ORIGIN_GLOBAL]);
  const fake = createFakeVscode();
  const store = createStore();

  function swapIn(version: Version) {
    const live = createLiveApi({
      vscode: fake.module,
      swapMessage: "swap",
      store
    });
    live.api.window.registerWebviewViewProvider(VIEW_TYPE, provider(version));
    return live;
  }

  swapIn({});
  const { webview } = await fake.showView(VIEW_TYPE);
  await swapIn({}).adoptViews();
  assert.equal(webview.htmlLoads, 1);

  await swapIn({
    csp: {
      connect: ["https://api.example.com"]
    }
  }).adoptViews();
  assert.equal(webview.htmlLoads, 2);
  assert.match(webview.html, /connect-src [^;"]* https:\/\/api\.example\.com/);

  await swapIn({
    options: {
      localResourceRoots: [fakeUri({ filePath: "/media" })]
    }
  }).adoptViews();
  assert.equal(webview.htmlLoads, 3);
  assert.deepEqual(webview.options.localResourceRoots?.map(String), ["/extension/out/pages", "/media"]);

  const last = swapIn({});
  await last.adoptViews();
  assert.equal(webview.htmlLoads, 4);
  assert.deepEqual(webview.options.localResourceRoots?.map(String), ["/extension/out/pages"]);
  last.dispose();
});
