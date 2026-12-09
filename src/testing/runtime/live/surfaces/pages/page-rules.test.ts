// A host swap never loads a new document into an open webview: a changed policy or options wait for the next one

import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";

import type * as vscode from "vscode";

import { createLiveApi } from "#runtime/live-api.cjs";
import { createWidening } from "#runtime/live/webviews/document-options.cjs";
import { createStore } from "#runtime/swap/kernel.cjs";
import { DECLARED_SOURCES_META, DEV_ORIGIN_GLOBAL, HOST_SWAP_MESSAGE } from "#shared/protocol.ts";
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
      swapMessage: HOST_SWAP_MESSAGE,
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

  // The declared sources are only told to the page
  await swapIn({ csp: EXTRA_CSP }).adoptViews();
  assert.equal(lines.length, 0);
  assert.deepEqual(
    webview.posted.find(message => DECLARED_SOURCES_META in Object(message)),
    {
      [DECLARED_SOURCES_META]: "connect-src https://api.example.com"
    }
  );

  const changes: Version[] = [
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
  assert.equal(lines.length, 1);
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
  assert.match(webview.html, /content="connect-src https:\/\/api\.example\.com">/);
  assert.deepEqual(webview.options.localResourceRoots?.map(String).slice(0, 2), ["/extension/out/pages", "/media"]);
  live.dispose();
});

test("a hidden page that is not retained gets what was pending for it", async context => {
  const { fake, swapIn } = setUp(context);
  swapIn({});
  const shown = await fake.showView(VIEW_TYPE);
  shown.show();
  await swapIn({
    options: {
      localResourceRoots: [fakeUri({ filePath: "/media" })]
    }
  }).adoptViews();
  assert.equal(shown.webview.options.localResourceRoots?.map(String).includes("/media"), false);

  shown.hide();
  assert.equal(shown.webview.htmlLoads, 2);
  assert.ok(shown.webview.options.localResourceRoots?.map(String).includes("/media"));
});

test("a development webview's roots take in the extension and the workspace, and nothing else", () => {
  const widen = createWidening({
    vscode: {
      extensions: {
        getExtension: () => ({ extensionUri: "/extension" })
      },
      workspace: {
        workspaceFolders: [{ uri: "/workspace" }]
      }
    },
    ownId: () => "me.sample"
  });
  const widened = widen({ localResourceRoots: [fakeUri({ filePath: "/media" })] });
  assert.deepEqual(widened.localResourceRoots?.map(String), ["/media", "/extension", "/workspace"]);
});
