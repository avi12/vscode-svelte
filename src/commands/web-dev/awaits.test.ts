import assert from "node:assert/strict";
import { test } from "node:test";

import { keepScopeOverAwaits } from "#commands/web-dev/awaits.ts";
import { AWAIT_HOOKS } from "#runtime/web/protocol.cjs";
import { AsyncLocalStorage, pauseScopes, resumeScopes } from "#runtime/web/shims/async-hooks.cjs";

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

test("a scope holds after an await, and not for what runs meanwhile", async () => {
  const storage = new AsyncLocalStorage<string>();
  const code = keepScopeOverAwaits(`await (await wait());\nreturn storage.getStore();`);
  const run = new AsyncFunction("storage", "wait", AWAIT_HOOKS.PAUSE, AWAIT_HOOKS.RESUME, code);
  const gate = Promise.withResolvers<void>();
  const answer = storage.run("status", () => run(storage, () => gate.promise, pauseScopes, resumeScopes));
  assert.equal(storage.getStore(), undefined);
  gate.resolve();
  assert.equal(await answer, "status");
  assert.equal(storage.getStore(), undefined);
});
