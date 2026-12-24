import assert from "node:assert/strict";
import { test } from "node:test";

import { Absence, createNamespace } from "./namespace.ts";

test("the names of a module that ran are in order, live, and all there will be", () => {
  const { exports, define, complete } = createNamespace();
  let count = 1;
  define({
    name: "second",
    get: () => count
  });
  define({
    name: "first",
    get: () => 0
  });
  complete();
  count = 2;
  assert.deepEqual(Object.entries(exports), [
    ["first", 0],
    ["second", 2]
  ]);
  assert.throws(() => Object.assign(exports, { third: 3 }), TypeError);
  assert.equal(Object.prototype.toString.call(exports), "[object Module]");
});

test("what a swap points an older version's names at can still be defined", () => {
  const { exports, define, complete } = createNamespace();
  define({
    name: "one",
    get: () => 1
  });
  complete();
  Object.defineProperty(exports, "one", { get: () => 2 });
  assert.equal(exports["one"], 2);
});

test("export * gives neither of two that differ, keeps one that both share, and yields to the module's own", () => {
  const shared = {};
  const { exports, define, exportAll, complete, absenceOf } = createNamespace();
  define({
    name: "own",
    get: () => "own"
  });
  exportAll({
    default: 1,
    own: "other",
    shared,
    clash: 1
  });
  exportAll({
    shared,
    clash: 2,
    last: 3
  });
  // A third does not bring back what the first two left out
  exportAll({ clash: 3 });
  complete();
  assert.deepEqual(Object.entries(exports), [
    ["last", 3],
    ["own", "own"],
    ["shared", shared]
  ]);
  assert.equal(absenceOf("own"), undefined);
  assert.equal(absenceOf("clash"), Absence.AMBIGUOUS);
  assert.equal(absenceOf("default"), Absence.MISSING);
});

test("a binding that an import cycle has not filled yet is no conflict", () => {
  const { exports, exportAll } = createNamespace();
  const unfilled = Object.defineProperty({}, "late", {
    enumerable: true,
    get() {
      throw new ReferenceError("Cannot access 'late' before initialization");
    }
  });
  exportAll(unfilled);
  exportAll({ late: 1 });
  assert.deepEqual(Object.keys(exports), ["late"]);
});

test("modules that export all of each other get the names that come later, and are final once all ran", () => {
  const index = createNamespace();
  const other = createNamespace();
  other.define({
    name: "own",
    get: () => 1
  });
  other.exportAll(index.exports);
  other.complete();
  assert.equal(other.absenceOf("late"), undefined);
  assert.ok(Object.isExtensible(other.exports));

  index.exportAll(other.exports);
  index.define({
    name: "late",
    get: () => 2
  });
  assert.equal(other.exports["late"], 2);
  assert.equal(index.exports["own"], 1);

  index.complete();
  assert.deepEqual(Object.keys(other.exports), ["late", "own"]);
  assert.equal(other.absenceOf("none"), Absence.MISSING);
  assert.equal(index.absenceOf("none"), Absence.MISSING);
  assert.ok(!Object.isExtensible(other.exports) && !Object.isExtensible(index.exports));
});
