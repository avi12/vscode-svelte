import assert from "node:assert/strict";
import { test } from "node:test";

import { removeNatives } from "#testing/es/natives.ts";

import { install as installChunks } from "./chunks.ts";
import { install as installConcat } from "./concat.ts";
import { install as installIncludes } from "./includes.ts";
import { install as installJoin } from "./join.ts";
import { install as installZip } from "./zip.ts";

removeNatives([
  "Iterator.concat",
  "Iterator.zip",
  "Iterator.zipKeyed",
  "Iterator.prototype.join",
  "Iterator.prototype.includes",
  "Iterator.prototype.chunks",
  "Iterator.prototype.windows"
]);
installConcat();
installZip();
installJoin();
installIncludes();
installChunks();

/** An iterable of numbers from 1 on that notes when it is closed before its end. */
function counting(count: number) {
  const closed: string[] = [];
  function* numbers() {
    let isDone = false;
    try {
      for (let i = 1; i <= count; i++) {
        yield i;
      }

      isDone = true;
    } finally {
      closed.push(isDone ? "ended" : "closed");
    }
  }

  return {
    values: numbers(),
    closed
  };
}

test("their iterators are the engine's own helpers, so every method of an iterator works on them", () => {
  const helper = Object.getPrototypeOf([].values().map(String));
  for (const iterator of [Iterator.concat([1]), Iterator.zip([[1]]), [1].values().chunks(1), [1].values().windows(1)]) {
    assert.equal(Object.getPrototypeOf(iterator), helper);
  }

  assert.deepEqual([1, 2, 3].values().chunks(2).map(String).toArray(), ["1,2", "3"]);
});

test("stopping early closes what they read from", () => {
  const first = counting(3);
  const second = counting(3);
  const rows = Iterator.zip([first.values, second.values]);
  assert.deepEqual(rows.next().value, [1, 1]);
  rows.return?.();
  assert.deepEqual([first.closed, second.closed], [["closed"], ["closed"]]);

  const joined = counting(3);
  assert.throws(() => joined.values.join(Object(Symbol("no text"))), TypeError);
  assert.deepEqual(joined.closed, []);

  const searched = counting(3);
  assert.equal(searched.values.includes(2), true);
  assert.deepEqual(searched.closed, ["closed"]);
});

test("zip ends with the shortest, goes on to the longest or insists on one length", () => {
  const columns = [[1, 2, 3], ["a"]];
  assert.deepEqual(Iterator.zip(columns).toArray(), [[1, "a"]]);
  assert.deepEqual(
    Iterator.zip(columns, {
      mode: "longest",
      padding: [0, "-"]
    }).toArray(),
    [
      [1, "a"],
      [2, "-"],
      [3, "-"]
    ]
  );
  assert.throws(() => Iterator.zip(columns, { mode: "strict" }).toArray(), TypeError);
});

test("windows leaves out one that is not full, unless it is asked for", () => {
  assert.deepEqual([1, 2].values().windows(3).toArray(), []);
  assert.deepEqual([1, 2].values().windows(3, "allow-partial").toArray(), [[1, 2]]);
  assert.throws(() => [1].values().windows(0), RangeError);
});

test("includes compares as Array.prototype.includes and can skip", () => {
  assert.equal([Number.NaN].values().includes(Number.NaN), true);
  assert.equal([1, 2].values().includes(1, 1), false);
});

test("join writes nothing for null and undefined", () => {
  assert.equal([1, null, undefined, 2].values().join("-"), "1---2");
});
