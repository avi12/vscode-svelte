import assert from "node:assert/strict";
import { test } from "node:test";

import { mayHoldIterator } from "./iterator-reach.ts";

/** An iterator of these can get to a call of `join`. */
const HELD = [
  "function* numbers() { yield 1; } show(numbers().join());",
  "show({ *numbers() { yield 1; } }.numbers());",
  "const keys = map.keys(); show(keys.includes(1));",
  "show(map?.values().join());",
  "show(map.values?.().join());",
  "show(map.values().map(show).filter(Boolean).join());",
  "show([...read(map.entries())]);",
  "show([...map.keys().join()], ...map.values()?.join());",
  "for (const key of map.keys().join()) { show(key); }",
  "show(text.matchAll(/a/gu).join());",
  "show(list[Symbol.iterator]().join());",
  "show(list[`values`]().join());",
  "const start = list[Symbol.iterator]; show(start.call(list));",
  "const { [Symbol.iterator]: start } = list; show(start.call(list));",
  "function first({ [Symbol.iterator]: start }) { return start; }",
  "show(Map.prototype.keys.call(map));",
  "const read = Function.prototype.call.bind(Map.prototype.keys); show(read(map));",
  "const { values } = Array.prototype; show(values.call(list));",
  "show(Iterator.from(source).join());",
  "class Rows extends Iterator { next() {} }",
  "show([...(isKey ? read(map.keys()) : [])]);",
  "import source from './source.js'; show(source.keys());",
  "class List { *[Symbol.iterator]() { yield 1; } } show(new List()[Symbol.iterator]().join());",
  "class List { static *rows() { yield 1; } } show(List.rows().join());",
  "const { keys } = Map.prototype; show(keys.call(map).join());",
  "class Tree {\n//! walks the tree\n// @license\n*walk() { yield 1; } } show(new Tree().walk().join());"
];
/** In these every iterator ends where it is made, or there is none. */
const FREE = [
  "show([1, 2].join(), text.includes('a'));",
  "show([...map.keys()].join(), read(...map.values()));",
  "for (const [key, value] of map.entries()) { show(key, value); }",
  "for (const key of isKey ? map.keys() : []) { show(key); }",
  "show([...(map?.keys() ?? [])].join());",
  "const [first] = map.values(); show(first);",
  "[first] = map.values();",
  "show(new Set(map.values()), new Map(map.entries()));",
  "show(Array.from(map.values(), String).join(), Object.fromEntries(map.entries()));",
  "show(await Promise.all(map.values()));",
  "show(map.values().filter(Boolean).map(String).toArray().join());",
  "show(map.keys().next().value, map.keys().some(Boolean));",
  "show(Object.keys(map).join(), Object.entries(map).includes(1));",
  "async function* pages() { yield 1; }",
  "const { values } = schema; show(values.join(), schema.keys.includes('a'), schema.values);",
  "List.prototype[Symbol.iterator] = start; List.prototype.values = start;",
  "class List { [Symbol.iterator]() { return start; } values() { return []; } }",
  "class List { *[Symbol.iterator]() { yield 1; } } show([...new List()].join());",
  "show([...{ *[Symbol.iterator]() { yield 1; } }].join());",
  "show(`function* values()`, [1].join());"
];

for (const code of HELD) {
  test(`an iterator is held: ${code}`, () => assert.equal(mayHoldIterator(code), true));
}

for (const code of FREE) {
  test(`no iterator is held: ${code}`, () => assert.equal(mayHoldIterator(code), false));
}

test("code that does not parse may hold one", () => assert.equal(mayHoldIterator("const = map.keys()"), true));
