import assert from "node:assert/strict";
import { test } from "node:test";

import { keepScopeOverAwaits } from "#commands/web-dev/awaits.ts";
import { AWAIT_HOOKS } from "#runtime/web/protocol.cjs";
import { AsyncLocalStorage, pauseScopes, resumeScopes } from "#runtime/web/shims/async-hooks.cjs";

const LOOPS = `const seen = [];
async function* values(){ await wait(); yield 1; await wait(); yield 2; }
outer: for await (const value of values()) seen.push(storage.getStore());
seen.push(storage.getStore());
return seen;`;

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

test("a scope holds in a labelled for await, after it, and in an async generator", async () => {
  const storage = new AsyncLocalStorage<string>();
  const code = keepScopeOverAwaits(LOOPS);
  const run = new AsyncFunction("storage", "wait", AWAIT_HOOKS.PAUSE, AWAIT_HOOKS.RESUME, code);
  function wait() {
    return new Promise(resolve => {
      setTimeout(resolve, 1);
    });
  }
  const seen = await storage.run("status", () => run(storage, wait, pauseScopes, resumeScopes));
  assert.deepEqual(seen, ["status", "status", "status"]);
});
