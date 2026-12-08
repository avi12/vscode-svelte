// Webview panels, tree views, controllers and what they hold stay over a swap.
import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";

import type * as vscode from "vscode";

import { createLiveApi } from "#runtime/live-api.cjs";
import { createEventEmitter } from "#testing/runtime/fake-vscode.ts";
import { fakeContainers } from "#testing/runtime/live/fakes/fake-containers.ts";

const SCOPE = "background";
const VIEW_TYPE = "sample.panel";
const COMMAND = "sample.open";
const PAGE = "<!doctype html>";

function setUp(manifest?: () => unknown) {
  const fake = fakeContainers();
  const live = createLiveApi({
    vscode: fake.module,
    swapMessage: "liveSwap",
    ...(manifest && {
      manifest
    })
  });
  /** One generation's code, run as the entrypoint's. */
  function run<T>(task: () => T) {
    return live.runInScope({
      scope: SCOPE,
      task
    });
  }
  /** What the host does on an edit: ends the generation, activates the new one, then finishes the swap. */
  async function swap<T>(activate: () => T) {
    assert.deepEqual(live.disposeGeneration(SCOPE), []);
    await nextTurn();
    const result = run(activate);
    assert.deepEqual(await live.adoptViews(), []);
    await nextTurn();
    return result;
  }
  return {
    fake,
    api: live.api,
    forgetViews: live.forgetViews,
    run,
    swap
  };
}

/** A generation's panel code: shows the page and records what it sends. */
function openPanel({ api, heard }: { api: ReturnType<typeof setUp>["api"]; heard: unknown[] }) {
  const panel = api.window.createWebviewPanel(VIEW_TYPE, "Preview", 1);
  panel.webview.html = PAGE;
  panel.webview.onDidReceiveMessage(message => heard.push(message));
  return panel;
}

test("a panel that activate opens stays, with its page, answered by the new code only", async () => {
  const { fake, api, run, swap } = setUp();
  const old: string[] = [];
  const fresh: string[] = [];
  run(() =>
    openPanel({
      api,
      heard: old
    })
  );
  await swap(() =>
    openPanel({
      api,
      heard: fresh
    })
  );
  const [panel] = fake.panels;
  assert.ok(panel);
  panel.webview.receive("hello");

  assert.equal(fake.panels.length, 1);
  assert.equal(panel.webview.htmlLoads, 1);
  assert.deepEqual([old, fresh], [[], ["hello"]]);
});

test("a panel a command opened is handed to the new code by that command", async () => {
  const { fake, api, run, swap } = setUp();
  const heard: unknown[] = [];
  function activate() {
    api.commands.registerCommand(COMMAND, () =>
      openPanel({
        api,
        heard
      })
    );
  }
  run(activate);
  api.commands.executeCommand(COMMAND);
  await swap(activate);
  fake.panels[0]?.webview.receive("again");

  assert.equal(fake.panels.length, 1);
  assert.deepEqual(heard, ["again"]);
});

test("a panel nothing asks for again goes to its serializer", async () => {
  const { api, run, swap } = setUp();
  const restored: unknown[] = [];
  run(() =>
    openPanel({
      api,
      heard: []
    })
  );
  await swap(() =>
    api.window.registerWebviewPanelSerializer(VIEW_TYPE, {
      async deserializeWebviewPanel(panel) {
        restored.push(panel.webview.html);
      }
    })
  );

  assert.deepEqual(restored, [PAGE]);
});

test("a serializer gets the state the panel's page answers with", async () => {
  const { fake, api, run, swap } = setUp();
  const restored: unknown[] = [];
  run(() =>
    openPanel({
      api,
      heard: []
    })
  );
  const [panel] = fake.panels;
  assert.ok(panel);
  const { webview } = panel;
  const post = webview.postMessage.bind(webview);
  webview.postMessage = message => {
    const isQuestion = JSON.stringify(message) === JSON.stringify({ liveSwap: false });
    if (isQuestion) {
      const answer = {
        state: {
          page: 2
        }
      };
      queueMicrotask(() => webview.receive({ liveSwap: answer }));
    }

    return post(message);
  };
  await swap(() =>
    api.window.registerWebviewPanelSerializer(VIEW_TYPE, {
      async deserializeWebviewPanel(_panel, state) {
        restored.push(state);
      }
    })
  );

  assert.deepEqual(restored, [{ page: 2 }]);
  assert.equal(webview.messageListeners, 0);
});

test("a tree view stays, answered by the new data provider and refreshed", async () => {
  const { fake, api, run, swap } = setUp();
  function activate(version: string) {
    const changed = createEventEmitter<undefined>();
    const view = api.window.createTreeView("sample.tree", {
      treeDataProvider: {
        onDidChangeTreeData: changed.event,
        getChildren: () => [version],
        getTreeItem: (label: string) => ({ label })
      }
    });
    view.message = "loading";
    return view;
  }
  const first = run(() => activate("old"));
  let refreshes = 0;
  fake.trees[0]?.provider.onDidChangeTreeData?.(() => refreshes++);
  const second = await swap(() => activate("new"));

  assert.equal(second, first);
  assert.equal(fake.trees.length, 1);
  assert.equal(fake.trees[0]?.view.isDisposed, false);
  assert.deepEqual(await fake.trees[0]?.provider.getChildren(), ["new"]);
  assert.equal(refreshes, 1);
});

test("a test controller keeps its items; the old run profile goes", async () => {
  const { fake, api, run, swap } = setUp();
  function activate() {
    const controller = api.tests.createTestController("sample", "Sample");
    controller.createRunProfile();
    return controller;
  }
  const first = run(activate);
  first.items.add("passed");
  const second = await swap(activate);

  assert.equal(second, first);
  assert.deepEqual([...second.items], ["passed"]);
  assert.deepEqual(
    fake.controllers[0]?.children.map(profile => profile.isDisposed),
    [true, false]
  );
});

test("a comment controller keeps its threads, with what users wrote", async () => {
  const { fake, api, run, swap } = setUp();
  function activate() {
    return api.comments.createCommentController("sample").createCommentThread("file:///a");
  }
  const thread = run(activate);
  thread.comments.push("a reply");
  const again = await swap(activate);

  assert.equal(again, thread);
  assert.deepEqual(again.comments, ["a reply"]);
  assert.equal(fake.controllers.length, 1);
  await swap(() => api.comments.createCommentController("sample"));
  assert.equal(thread.isDisposed, false);
});

test("a thread the old code disposed in the swap is handed to the new code", async () => {
  const { fake, api, run, swap } = setUp();
  function activate() {
    return api.comments.createCommentController("sample").createCommentThread("file:///a");
  }
  const thread = run(activate);
  thread.dispose();
  const again = await swap(activate);

  assert.equal(again, thread);
  assert.equal(thread.isDisposed, false);
  assert.equal(fake.controllers.length, 1);
});

test("a thread asked for again after the controller's options changed is made anew", async () => {
  const { api, run, swap } = setUp();
  function activate(prompt?: string) {
    const controller = api.comments.createCommentController("sample", "Sample");
    if (prompt !== undefined) {
      Object.assign(controller, {
        options: {
          prompt
        }
      });
    }

    return controller.createCommentThread("file:///a");
  }
  const first = run(() => activate("old"));
  const same = await swap(() => activate("old"));
  assert.equal(same, first);

  const changed = await swap(() => activate("new"));
  assert.notEqual(changed, first);
  assert.equal(first.isDisposed, true);

  const removed = await swap(() => activate());
  assert.notEqual(removed, changed);
  assert.equal(changed.isDisposed, true);
});

test("a tree view VS Code does not know yet is asked for only once it is contributed", async () => {
  const views: { id: string }[] = [];
  const { fake, api, run, swap, forgetViews } = setUp(() => ({
    contributes: {
      views: {
        explorer: views
      }
    }
  }));
  function activate() {
    const view: vscode.TreeView<string> = Object(
      api.window.createTreeView("sample.tree", {
        treeDataProvider: {
          getChildren: () => [],
          getTreeItem: (label: string) => ({ label })
        }
      })
    );
    view.onDidChangeSelection(() => undefined);
    return view;
  }
  const pending = run(activate);
  assert.equal(pending.visible, false);
  await pending.reveal("row");
  assert.equal(fake.trees.length, 0);

  views.push({ id: "sample.tree" });
  assert.deepEqual(forgetViews(["sample.tree"]), [SCOPE]);
  await swap(activate);
  assert.equal(fake.trees.length, 1);
});

test("source control keeps its message and groups; a group the new code drops goes", async () => {
  const { fake, api, run, swap } = setUp();
  function activate(groups: string[]) {
    const control = api.scm.createSourceControl("sample");
    return {
      control,
      groups: groups.map(id => control.createResourceGroup(id))
    };
  }
  const first = run(() => activate(["staged", "dropped"]));
  first.control.inputBox.value = "fix: typo";
  const second = await swap(() => activate(["staged"]));

  assert.equal(second.control.inputBox.value, "fix: typo");
  assert.equal(second.groups[0], first.groups[0]);
  assert.deepEqual(
    fake.controllers[0]?.children.map(group => group.isDisposed),
    [false, true]
  );
});

test("a notebook controller stays, with the new handler", async () => {
  const { fake, api, run, swap } = setUp();
  function activate(handler: string) {
    return api.notebooks.createNotebookController("sample", "notes", "Sample", handler);
  }
  const first = run(() => activate("old"));
  const second = await swap(() => activate("new"));

  assert.equal(second, first);
  assert.equal(fake.controllers[0]?.executeHandler, "new");
});

test("a status bar message with a time keeps it; one without ends with its code", async () => {
  const { fake, api, run, swap } = setUp();
  run(() => {
    api.window.setStatusBarMessage("Saved", 5000);
    api.window.setStatusBarMessage("Watching");
  });
  await swap(() => {});

  assert.deepEqual(
    fake.messages.map(message => message.isDisposed),
    [false, true]
  );
});
