import assert from "node:assert/strict";
import { test } from "node:test";

import { removeNatives } from "#testing/es/natives.ts";

import { install } from "./upsert.ts";

removeNatives([
  "Map.prototype.getOrInsert",
  "Map.prototype.getOrInsertComputed",
  "WeakMap.prototype.getOrInsert",
  "WeakMap.prototype.getOrInsertComputed"
]);
install();

test("a value that is there stays, even undefined", () => {
  const map = new Map<string, number | undefined>([["a", undefined]]);
  assert.equal(map.getOrInsert("a", 1), undefined);
  assert.equal(map.getOrInsert("b", 2), 2);
  assert.equal(
    map.getOrInsertComputed("b", () => assert.fail("it is there")),
    2
  );
});

test("the callback gets the key, and what it adds under the key itself gives way", () => {
  const map = new Map<number, string>();
  const value = map.getOrInsertComputed(-0, key => {
    assert.ok(Object.is(key, 0));
    map.set(key, "within");
    return "returned";
  });
  assert.equal(value, "returned");
  assert.deepEqual([...map], [[0, "returned"]]);
});

test("a WeakMap refuses a key that it cannot hold before it calls anything", () => {
  const weak = new WeakMap<object, number>();
  const key = {};
  assert.equal(weak.getOrInsert(key, 1), 1);
  assert.equal(
    weak.getOrInsertComputed(key, () => 2),
    1
  );
  assert.throws(() => weak.getOrInsertComputed(JSON.parse("1"), () => assert.fail("no key")), TypeError);
});
