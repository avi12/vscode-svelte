// The web runner gives each module its timers too: what a version made while it was evaluated ends once the next one ran
import assert from "node:assert/strict";
import { test } from "node:test";

import { createLiveApi } from "#runtime/live-api.ts";
import { createWebRunner } from "#runtime/web/runner.ts";
import { createFakeVscode } from "#testing/runtime/fake-vscode.ts";

const MODULE = "/extension/lib/poll.ts";

test("a new version of a module ends the interval of the one before", async context => {
  const { module: vscode } = createFakeVscode();
  const live = createLiveApi({
    vscode,
    swapMessage: "swap"
  });
  context.after(() => live.dispose());
  const started: unknown[] = [];
  const cleared: unknown[] = [];
  context.mock.method(globalThis, "setInterval", () => started.push(started.length));
  context.mock.method(globalThis, "clearInterval", (timer: unknown) => cleared.push(timer));
  const runner = createWebRunner({
    fetchModule: async () => "setInterval(() => {}, 1000);",
    fetchDependency: () => Promise.reject(new Error("no dependencies here")),
    resolveComputed: async () => undefined,
    api: live.api,
    preamble: "",
    fetch: globalThis.fetch,
    handles: live.handles
  });
  await runner.import(MODULE);
  runner.evaluatedModules.invalidateModule({ id: MODULE });
  assert.deepEqual(cleared, []);
  await runner.import(MODULE);
  assert.equal(started.length, 2);
  assert.deepEqual(cleared, [1]);
});
