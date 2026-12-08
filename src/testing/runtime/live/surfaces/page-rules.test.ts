// A host swap never loads a new document into an open webview: a changed policy or options wait for the next one

import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";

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

const EXTRA_CSP = { connect: ["https://api.example.com"] };

function setUp(context: TestContext) {
  const globals: Record<string, unknown> = globalThis;
  globals[DEV_ORIGIN_GLOBAL] = "http://localhost:5000";
  context.after(() => delete globals[DEV_ORIGIN_GLOBAL]);
  const fake = createFakeVscode();
  const store = createStore();
  const lines: string[] = [];

  function swapIn(version: Version) {
    const live = createLiveApi({
      vscode: fake.module,
      swapMessage: "swap",
      note: line => lines.push(line),
      store
    });
    live.api.window.registerWebviewViewProvider(VIEW_TYPE, provider(version));
    return live;
  }

  return {
    fake,
    lines,
    swapIn
  };
}

test("an open view keeps its document and options, and says once what is pending", async context => {
  const { fake, lines, swapIn } = setUp(context);
  swapIn({});
  const { webview } = await fake.showView(VIEW_TYPE);
  const { html, options } = webview;
  await swapIn({}).adoptViews();
  assert.equal(lines.length, 0);

  const changes: Version[] = [
    { csp: EXTRA_CSP },
    {
      options: {
        localResourceRoots: [fakeUri({ filePath: "/media" })]
      }
    }
  ];
  for (const change of changes) {
    await swapIn(change).adoptViews();
  }
  assert.equal(webview.htmlLoads, 1);
  assert.equal(webview.html, html);
  assert.equal(webview.options, options);
  assert.equal(lines.length, 2);
  assert.match(lines[0] ?? "", /^Pending: sample\.view keeps the page it shows/);
});

test("the next view opened gets the new policy and options", async context => {
  const { fake, swapIn } = setUp(context);
  swapIn({});
  const first = await fake.showView(VIEW_TYPE);
  const live = swapIn({
    csp: EXTRA_CSP,
    options: {
      localResourceRoots: [fakeUri({ filePath: "/media" })]
    }
  });
  await live.adoptViews();
  first.close();

  const { webview } = await fake.showView(VIEW_TYPE);
  assert.match(webview.html, /connect-src [^;"]* https:\/\/api\.example\.com/);
  assert.deepEqual(webview.options.localResourceRoots?.map(String), ["/extension/out/pages", "/media"]);
  live.dispose();
});
