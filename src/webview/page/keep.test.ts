import assert from "node:assert/strict";
import { resolveObjectURL } from "node:buffer";
import { test } from "node:test";
import type { TestContext } from "node:test";

import { keep, release, renderLoop, startWorker } from "./keep.ts";

/** The globals, where the page's window defines its animation frames. */
const GLOBALS: Record<string, unknown> = globalThis;

/** Animation frames the test runs by hand, for the rest of the test. */
function useFrames(context: TestContext) {
  const pending = new Map<number, (time: number) => void>();
  let next = 0;
  GLOBALS["requestAnimationFrame"] = (callback: (time: number) => void) => {
    next += 1;
    pending.set(next, callback);
    return next;
  };
  GLOBALS["cancelAnimationFrame"] = (handle: number) => pending.delete(handle);
  context.after(() => {
    delete GLOBALS["requestAnimationFrame"];
    delete GLOBALS["cancelAnimationFrame"];
  });
  return {
    pending: () => pending.size,
    run(time: number) {
      const due = [...pending.values()];
      pending.clear();
      for (const callback of due) {
        callback(time);
      }
    }
  };
}

test("a kept value is made once, and anew when its deps change, disposing the old one", () => {
  const disposed: string[] = [];
  function make(source: string) {
    return keep({
      key: "test:program",
      deps: [source],
      create: () => ({ source }),
      dispose: program => disposed.push(program.source)
    });
  }

  const first = make("v1");
  assert.equal(make("v1"), first);
  assert.deepEqual(disposed, []);

  const second = make("v2");
  assert.notEqual(second, first);
  assert.deepEqual(disposed, ["v1"]);

  release("test:program");
  assert.deepEqual(disposed, ["v1", "v2"]);
  assert.notEqual(make("v2"), second);
  release("test:program");
});

test("the latest dispose is the one called", () => {
  const calls: string[] = [];
  keep({
    key: "test:dispose",
    create: () => 1,
    dispose: () => calls.push("old")
  });
  keep({
    key: "test:dispose",
    create: () => 2,
    dispose: () => calls.push("new")
  });
  release("test:dispose");
  assert.deepEqual(calls, ["new"]);
});

test("a render loop runs once per frame and takes a swapped frame without a second loop", context => {
  const frames = useFrames(context);
  const drawn: string[] = [];
  renderLoop({
    key: "test",
    frame: () => drawn.push("v1")
  });
  frames.run(1);
  const stop = renderLoop({
    key: "test",
    frame: () => drawn.push("v2")
  });
  assert.equal(frames.pending(), 1);
  frames.run(2);
  assert.deepEqual(drawn, ["v1", "v2"]);

  stop();
  assert.equal(frames.pending(), 0);
});

test("a bundled worker starts from its own blob: URL, and one of another origin from one that imports it", async context => {
  const started: unknown[][] = [];
  GLOBALS["location"] = { href: "vscode-webview://a-page/index.html" };
  GLOBALS["Worker"] = class {
    constructor(...options: unknown[]) {
      started.push(options);
    }
  };
  context.after(() => {
    delete GLOBALS["location"];
    delete GLOBALS["Worker"];
  });

  const bundled = "blob:vscode-webview://a-page/0123";
  startWorker(bundled);
  const file = "https://resource.example/scene.js";
  startWorker(new URL(file));
  const [own, imported] = started;
  assert.deepEqual(own, [bundled, { type: "module" }]);
  assert.equal(await resolveObjectURL(String(imported?.[0]))?.text(), `import "${file}";\n`);
});
