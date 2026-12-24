// Each way a host module can resume, run as the web runner runs it: the scope of the code holds after it
import assert from "node:assert/strict";
import { AsyncLocalStorage as NodeStorage } from "node:async_hooks";
import { after, test } from "node:test";

import { startScopeService } from "#commands/web-dev/awaits.ts";
import { AWAIT_HOOKS } from "#runtime/web/protocol.ts";
import { AsyncLocalStorage } from "#runtime/web/shims/async-hooks.ts";
import { pauseScopes, resumeScopes } from "#runtime/web/shims/suspensions.ts";
import { Binary, ensureServerBinary } from "#shared/native/native-binary.ts";

const service = startScopeService(ensureServerBinary({ name: Binary.PAGES }));
after(() => service.close());

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

/** What each piece of code has in reach, declared before it. */
const PRELUDE = `
const seen = [];
function look() { seen.push(storage.getStore()); }
function wait(value) { return new Promise(resolve => { setTimeout(resolve, 1, value); }); }
function resource() { return { async [Symbol.asyncDispose]() { look(); await wait(); } }; }
async function* closing() { try { yield 1; yield 2; } finally { await wait(); } }
async function* failing() { await wait(); throw new Error("ended"); }
`;

/** Each piece of code, by what it shows. It calls `look()` where the scope has to hold. */
const RESUMPTIONS = {
  "catch after a rejected await": "try { await Promise.reject(1); } catch { look(); } look();",
  "finally after a rejected await": "try { try { await Promise.reject(1); } finally { look(); } } catch { look(); }",
  "finally after an await in catch":
    "try { try { throw 1; } catch { await Promise.reject(1); } finally { look(); } } catch {} look();",
  "catch with a pattern": "try { await Promise.reject({ a: 1 }); } catch ({ a }) { look(); }",
  "a try in the bare body of an if": "if (seen) try { await Promise.reject(1); } catch {} else look(); look();",
  "a rejected for await": "try { for await (const value of failing()) look(); } catch { look(); } look();",
  "a for await left by break": "for await (const value of closing()) { look(); break; } look();",
  "a for await left for an outer loop":
    "outer: for (const turn of [1, 2]) { look(); for await (const value of closing()) continue outer; } look();",
  "a for await left by return":
    "async function first() { for await (const value of closing()) return value; } await first(); look();",
  "a for await whose body is an await": "for await (const value of [1, 2]) await wait(look()); look();",
  "a for await whose body is a yield":
    "async function* each() { for await (const value of [1, 2]) yield look(); look(); } for await (const value of each()); look();",
  "a for await whose body is another":
    "for await (const outer of [[1], [2]]) for await (const inner of outer) look(); look();",
  "a block with await using": "{ await using one = resource(); await using two = resource(); look(); } look();",
  "a loop whose body has await using":
    "for (const turn of [1, 2]) { look(); await using one = resource(); if (turn === 1) continue; look(); } look();",
  "await using of nothing": "{ await using one = null; } look();",
  "a for await using": "for (await using one of [resource(), resource()]) look(); look();",
  "a for await using left by break": "for (await using one of [resource(), resource()]) break; look();",
  "a for await of await using": "for await (await using one of [resource(), wait(resource())]) look(); look();",
  "a classic for with await using":
    "outer: for (await using one = resource(), state = { turn: 0, async [Symbol.asyncDispose]() {} }; state.turn < 2; state.turn++) { look(); continue outer; } look();",
  "the return of an async generator":
    "async function* values() { try { return Promise.reject(1); } catch { look(); } } await values().next(); look();"
};

for (const [name, code] of Object.entries(RESUMPTIONS)) {
  test(`the scope holds: ${name}`, async () => {
    const storage = new AsyncLocalStorage<string>();
    const body = await service.keepScopeOverAwaits(`${PRELUDE}${code}\nreturn seen;`);
    const run = new AsyncFunction("storage", AWAIT_HOOKS.PAUSE, AWAIT_HOOKS.RESUME, `"use strict";${body}`);
    const seen: unknown[] = await storage.run("status", () => run(storage, pauseScopes, resumeScopes));
    assert.ok(seen.length > 0);
    assert.deepEqual(
      seen,
      seen.map(() => "status")
    );
    assert.equal(storage.getStore(), undefined);
  });
}

/** What both hosts' storages do. */
interface Scoped {
  run: (store: string, task: () => unknown) => unknown;
  getStore: () => string | undefined;
}

/** What `code`, which makes what others call from another scope, answers in Node and in a web worker. */
async function comparedWithNode(code: string) {
  const answers: unknown[] = [];
  const storages: Scoped[] = [new NodeStorage<string>(), new AsyncLocalStorage<string>()];
  for (const storage of storages) {
    const body = storage instanceof NodeStorage ? code : await service.keepScopeOverAwaits(code);
    const run = new AsyncFunction("storage", AWAIT_HOOKS.PAUSE, AWAIT_HOOKS.RESUME, `"use strict";${PRELUDE}${body}`);
    const { first, second, seen } = await run(storage, pauseScopes, resumeScopes);
    await storage.run("one", first);
    const between = storage.getStore();
    // In one turn with what follows it, as an event's listener is
    const running = storage.run("two", second);
    const after = storage.getStore();
    await running;
    answers.push({
      seen,
      between,
      after,
      last: storage.getStore()
    });
  }
  return answers;
}

/** Each has `first` run in one scope, then `second` in another. */
const CALLERS = {
  "a generator, advanced by next()": `
    function* ids() { let id = 0; while (true) { look(); yield id++; } }
    const it = ids();
    return { seen, first() { it.next(); look(); }, second() { it.next(); look(); } };`,
  "a finally of a generator, run by return()": `
    function* ids() { try { yield 1; } finally { look(); } }
    const it = ids();
    return { seen, first() { it.next(); }, second() { it.return(); look(); } };`,
  "an async generator, advanced by next()": `
    async function* events() { while (true) { look(); await wait(); look(); yield 1; } }
    const it = events();
    return { seen, async first() { await it.next(); look(); }, async second() { const next = it.next(); look(); await next; look(); } };`,
  "what an async generator keeps, after next() in another scope": `
    async function* events() {
      using one = { [Symbol.dispose]: look };
      try { yield 1; look(); await Promise.reject(1); } catch { look(); }
      await Promise.reject(1);
    }
    const it = events();
    return { seen, async first() { await it.next(); }, async second() { try { await it.next(); } catch { look(); } } };`,
  "a resource whose block is left by a rejection": `
    async function leave() { using one = { [Symbol.dispose]: look }; await Promise.reject(1); }
    async function first() { try { await leave(); } catch { look(); } }
    return { seen, first, second: first };`,
  "a resource beside one whose awaited value rejects": `
    async function leave() { using one = { [Symbol.dispose]: look }, two = await Promise.reject(1); }
    async function first() { try { await leave(); } catch { look(); } }
    return { seen, first, second: first };`,
  "the resource of a for of whose body rejects": `
    async function leave() { for (using one of [{ [Symbol.dispose]: look }]) await Promise.reject(1); }
    async function first() { try { await leave(); } catch { look(); } }
    return { seen, first, second: first };`,
  "the resource of a for await whose body rejects": `
    async function leave() { for await (using one of [{ [Symbol.dispose]: look }]) await Promise.reject(1); }
    async function first() { try { await leave(); } catch { look(); } }
    return { seen, first, second: first };`
};

for (const [name, code] of Object.entries(CALLERS)) {
  test(`the scope is the one that Node gives: ${name}`, async () => {
    const [inNode, inWorker] = await comparedWithNode(code);
    assert.deepEqual(inWorker, inNode);
  });
}

/** V8 before 15 disposes of it after each iteration. */
const HEAD_RESOURCE = `
const log = [];
for (using state = { turn: 0, [Symbol.dispose]() { log.push("disposed"); } }; state.turn < 2; state.turn++) log.push(state.turn);
return log;`;

test("a resource declared in the head of a classic for is disposed of once, when the loop ends", async () => {
  const body = await service.keepScopeOverAwaits(HEAD_RESOURCE);
  assert.deepEqual(await new AsyncFunction(body)(), [0, 1, "disposed"]);
});
