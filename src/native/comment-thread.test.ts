// The comment thread view against a fake of the VS Code API
import assert from "node:assert/strict";
import { beforeEach, it } from "node:test";

import { fakeUri } from "#testing/window/fake-uri.ts";
import { fakeEditor, useFakeVscode } from "#testing/window/fake-vscode-module.ts";

useFakeVscode();
const { Range } = await import("vscode");
const { createThreadView } = await import("./comment-thread.ts");

interface FakeThread {
  comments: unknown[];
  isDisposed: boolean;
  label?: string;
}

const threads: FakeThread[] = [];
const registered = new Map<string, (argument?: unknown) => unknown>();

beforeEach(() => {
  threads.length = 0;
  registered.clear();
  fakeEditor.answers.set("createCommentController", () => ({
    createCommentThread() {
      const thread: FakeThread & { dispose(): void } = {
        comments: [],
        isDisposed: false,
        dispose() {
          thread.isDisposed = true;
        }
      };
      threads.push(thread);
      return thread;
    },
    dispose: () => undefined
  }));
  fakeEditor.answers.set("registerCommand", (...args: never[]) => {
    const [command = "", run] = args;
    registered.set(command, run ?? (() => undefined));
    return { dispose: () => registered.delete(command) };
  });
});

function state({
  line = 1,
  texts = ["one", "two"]
}: {
  line?: number;
  texts?: string[];
} = {}) {
  return {
    uri: fakeUri({ filePath: "/a" }),
    range: new Range(line, 0, line, 0),
    label: `at ${line}`,
    comments: texts.map(markdown => ({
      author: "a",
      markdown
    }))
  };
}

it("keeps the thread and the unchanged comments over an update", () => {
  const view = createThreadView({
    id: "demo",
    title: "Demo"
  });
  view.show(state());
  const [first, second] = threads[0]?.comments ?? [];
  view.show(state({ texts: ["one", "three"] }));

  assert.equal(threads.length, 1);
  assert.equal(threads[0]?.comments[0], first);
  assert.notEqual(threads[0]?.comments[1], second);
});

it("moves to a new place and goes on hide", () => {
  const view = createThreadView({
    id: "demo",
    title: "Demo"
  });
  view.show(state());
  view.show(state({ line: 9 }));
  view.hide();

  assert.deepEqual(
    threads.map(thread => thread.isDisposed),
    [true, true]
  );
  assert.equal(threads[1]?.label, "at 9");
});

it("hands actions and reply text to the handlers, and unregisters them", () => {
  const heard: string[] = [];
  const view = createThreadView({
    id: "demo",
    title: "Demo",
    actions: {
      next: () => heard.push("next")
    },
    replies: {
      ask: text => heard.push(text)
    }
  });
  registered.get("next")?.({});
  registered.get("ask")?.({ text: " why " });
  registered.get("ask")?.();

  assert.deepEqual(heard, ["next", "why"]);
  view.dispose();
  assert.equal(registered.size, 0);
});
