import assert from "node:assert/strict";
import { test } from "node:test";

import { AsyncLocalStorage } from "#runtime/web/shims/async-hooks.ts";
import { pauseScopes, resumeScopes } from "#runtime/web/shims/suspensions.ts";

test("what held outside holds again once several pieces of code resumed in one turn", async () => {
  const storage = new AsyncLocalStorage<string>();
  const seen: (string | undefined)[] = [];
  async function suspending() {
    resumeScopes(pauseScopes(), await undefined);
    const scopes = pauseScopes();
    await undefined;
    seen.push(storage.getStore());
    return scopes;
  }
  async function resuming(name: string) {
    const scopes = storage.run(name, pauseScopes);
    await undefined;
    resumeScopes(scopes, undefined);
    seen.push(storage.getStore());
  }
  await Promise.all([resuming("one"), resuming("two"), suspending()]);
  assert.deepEqual(seen, ["one", "two", undefined]);
  assert.equal(storage.getStore(), undefined);
});

test("scopes that hold already are not put back later, when other code runs", async () => {
  const storage = new AsyncLocalStorage<string>();
  const answer = storage.run("status", () => resumeScopes(pauseScopes(), "value"));
  assert.equal(answer, "value");
  await undefined;
  assert.equal(storage.getStore(), undefined);
});
