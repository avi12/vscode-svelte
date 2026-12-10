import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import type * as vscode from "vscode";

import type { createLiveApi } from "#runtime/live-api.ts";
import { createStore } from "#runtime/swap/kernel.ts";
import { createFakeVscode } from "#testing/runtime/fake-vscode.ts";

const RUNTIME_FOLDER = fileURLToPath(new URL("../../../../runtime/", import.meta.url));
const STORE_DATA = path.join(RUNTIME_FOLDER, "swap", "store-data.ts");
const VIEW_TYPE = "sample.view";
const COMMAND = "sample.run";
const SCOPE = "sample";

const nodeRequire = createRequire(import.meta.url);

/** The live modules as the loader requires them anew after an edit: all but the store's data, which the entrypoints hold. */
function requireLiveApiAnew() {
  for (const file of Object.keys(nodeRequire.cache)) {
    const isReloaded = file.startsWith(RUNTIME_FOLDER) && file !== STORE_DATA;
    if (isReloaded) {
      delete nodeRequire.cache[file];
    }
  }

  const loaded: { createLiveApi: typeof createLiveApi } = nodeRequire(path.join(RUNTIME_FOLDER, "live-api.ts"));
  return loaded;
}

function pageProvider() {
  return {
    resolutions: 0,
    resolveWebviewView(view: vscode.WebviewView) {
      this.resolutions++;
      view.webview.html = "<!doctype html>";
    }
  };
}

test("what VS Code and the entrypoints hold keeps working, on the new code, after the live modules are swapped", async () => {
  const fake = createFakeVscode();
  const store = createStore();
  const first = requireLiveApiAnew().createLiveApi({
    vscode: fake.module,
    swapMessage: "first",
    ownerOf: () => "first owner",
    store
  });
  const oldProvider = pageProvider();
  first.runInScope({
    scope: SCOPE,
    task() {
      first.api.window.registerWebviewViewProvider(VIEW_TYPE, oldProvider);
      first.api.commands.registerCommand(COMMAND, () => first.currentScope());
    }
  });
  const open = await fake.showView(VIEW_TYPE);
  assert.equal(await first.api.commands.executeCommand(COMMAND), SCOPE);

  first.beginSwap();
  first.disposeGeneration(SCOPE);
  const secondModule = requireLiveApiAnew();
  const second = secondModule.createLiveApi({
    vscode: fake.module,
    swapMessage: "second",
    ownerOf: () => "second owner",
    store
  });
  assert.notEqual(second.runInScope, undefined);
  const newProvider = pageProvider();
  second.runInScope({
    scope: SCOPE,
    task: () => second.api.window.registerWebviewViewProvider(VIEW_TYPE, newProvider)
  });

  // The identities the entrypoints and the require hook hold
  assert.equal(second.api, first.api);
  assert.equal(second.runInScope, first.runInScope);
  assert.equal(second.currentScope, first.currentScope);
  // What the first version made answers from the second's code: outside any scope it asks the newest `ownerOf`
  assert.equal(first.currentScope(), "second owner");
  assert.deepEqual(await second.adoptViews(), []);
  assert.equal(newProvider.resolutions, 1);
  assert.equal(open.webview.htmlLoads, 1);
  assert.deepEqual(open.webview.posted, [{ second: true }]);

  // VS Code's own registration, made by the first version, resolves a view opened later with the second's provider
  await fake.showView(VIEW_TYPE);
  assert.equal(newProvider.resolutions, 2);
  assert.equal(oldProvider.resolutions, 1);
  second.dispose();
  assert.equal(fake.providers.size, 0);
});

test("the second version's own registrations replace the first's, and a view keeps its page", async () => {
  const fake = createFakeVscode();
  const store = createStore();
  const first = requireLiveApiAnew().createLiveApi({
    vscode: fake.module,
    swapMessage: "first",
    store
  });
  const provider = pageProvider();
  first.api.window.registerWebviewViewProvider(VIEW_TYPE, provider);
  const open = await fake.showView(VIEW_TYPE);
  const second = requireLiveApiAnew().createLiveApi({
    vscode: fake.module,
    swapMessage: "second",
    store
  });
  const replacement = pageProvider();
  second.api.window.registerWebviewViewProvider(VIEW_TYPE, replacement);
  assert.deepEqual(await second.adoptViews(), []);
  assert.equal(replacement.resolutions, 1);
  assert.equal(open.webview.htmlLoads, 1);
  second.dispose();
});
