// A tree icon edited in place reaches VS Code, which caches images by their URL, under a new one
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { createIconVersions } from "#runtime/host/icon-versions.cjs";
import { createLiveApi } from "#runtime/live-api.cjs";
import { createFakeVscode } from "#testing/runtime/fake-vscode.ts";

const Uri = {
  file: (file: string) => ({
    scheme: "file",
    fsPath: file
  })
};

interface Provider {
  onDidChangeTreeData?(listener: () => void): unknown;
  getTreeItem(element: string): object;
  getChildren(): unknown[];
}

test("a tree item's icon is handed out under a URL that follows its content", () => {
  const folder = mkdtempSync(path.join(tmpdir(), "vscode-svelte-icon-"));
  const file = path.join(folder, "icon.svg");
  writeFileSync(file, "<svg/>");
  const treeItem = createIconVersions({
    uris: Uri,
    folder: path.join(folder, "copies")
  });
  const item = {
    label: "one",
    iconPath: Uri.file(file)
  };

  const first = treeItem(item).iconPath.fsPath;
  assert.equal(treeItem(item).iconPath.fsPath, first);
  writeFileSync(file, "<svg><path/></svg>");
  const second = treeItem({
    iconPath: {
      light: file,
      dark: file
    }
  }).iconPath;

  assert.notEqual(second.light.fsPath, first);
  assert.equal(readFileSync(second.dark.fsPath, "utf8"), "<svg><path/></svg>");
  assert.equal(item.iconPath.fsPath, file);
});

test("VS Code is given the versioned items, and asks again on a refresh", () => {
  const fake = createFakeVscode();
  const registered: Provider[] = [];
  const live = createLiveApi({
    vscode: {
      ...fake.module,
      window: {
        ...fake.module.window,
        registerTreeDataProvider(_viewId: string, provider: Provider) {
          registered.push(provider);
          return { dispose() {} };
        }
      }
    },
    swapMessage: "liveSwap",
    treeItem: item => ({
      ...item,
      isVersioned: true
    })
  });
  live.runInScope({
    scope: "background",
    task: () =>
      live.api.window.registerTreeDataProvider("lab.tree", {
        getTreeItem: () => ({ label: "one" }),
        getChildren: () => []
      })
  });
  const [given] = registered;
  assert.ok(given);
  let asked = 0;
  given.onDidChangeTreeData?.(() => asked++);

  live.refreshTrees();

  assert.equal(asked, 1);
  assert.deepEqual(given.getTreeItem("element"), {
    label: "one",
    isVersioned: true
  });
});
