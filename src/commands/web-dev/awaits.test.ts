import assert from "node:assert/strict";
import { after, test } from "node:test";

import { startScopeService } from "#commands/web-dev/awaits.ts";
import { AWAIT_HOOKS } from "#runtime/web/protocol.ts";
import { AsyncLocalStorage, pauseScopes, resumeScopes } from "#runtime/web/shims/async-hooks.ts";
import { Binary, ensureServerBinary } from "#shared/native/native-binary.ts";

const LOOPS = `const seen = [];
async function* values(){ await wait(); yield 1; await wait(); yield 2; }
outer: for await (const value of values()) seen.push(storage.getStore());
seen.push(storage.getStore());
return seen;`;

const service = startScopeService(ensureServerBinary({ name: Binary.PAGES }));
after(() => service.close());

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

test("a scope holds after an await, and not for what runs meanwhile", async () => {
  const storage = new AsyncLocalStorage<string>();
  const code = await service.keepScopeOverAwaits(`await (await wait());\nreturn storage.getStore();`);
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
  const code = await service.keepScopeOverAwaits(LOOPS);
  const run = new AsyncFunction("storage", "wait", AWAIT_HOOKS.PAUSE, AWAIT_HOOKS.RESUME, code);
  function wait() {
    return new Promise(resolve => {
      setTimeout(resolve, 1);
    });
  }
  const seen = await storage.run("status", () => run(storage, wait, pauseScopes, resumeScopes));
  assert.deepEqual(seen, ["status", "status", "status"]);
});

test("a syntax error is reported, and the service keeps answering", async () => {
  await assert.rejects(service.keepScopeOverAwaits("const = ;"));
  assert.equal(await service.keepScopeOverAwaits("return 1;"), "return 1;");
});

test("code that holds U+2028 comes back whole", async () => {
  const code = await service.keepScopeOverAwaits("const text = 'a\u2028b'; await text;");
  assert.ok(code.includes("'a\u2028b'"), code);
});
