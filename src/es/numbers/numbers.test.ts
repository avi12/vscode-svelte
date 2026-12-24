import assert from "node:assert/strict";
import { test } from "node:test";

import { removeNatives } from "#testing/es/natives.ts";

import { install as installFloat16 } from "./float16.ts";
import { install as installSumPrecise } from "./sum-precise.ts";

const OVERFLOWING = 1e308;
const SMALLEST_HALF = 2 ** -24;
const LARGEST_HALF = 65_504;

removeNatives(["Math.sumPrecise", "Math.f16round", "DataView.prototype.getFloat16", "DataView.prototype.setFloat16"]);
installSumPrecise();
installFloat16();

test("a sum is rounded once, however large or small its parts are", () => {
  assert.equal(Math.sumPrecise([0.1, 0.2, 0.3]), 0.6);
  assert.equal(Math.sumPrecise([1e20, 0.1, -1e20]), 0.1);
  assert.equal(Math.sumPrecise([OVERFLOWING, OVERFLOWING, -OVERFLOWING]), OVERFLOWING);
  assert.equal(Math.sumPrecise([Number.MIN_VALUE, Number.MIN_VALUE]), 2 * Number.MIN_VALUE);
  assert.equal(Math.sumPrecise([OVERFLOWING, OVERFLOWING]), Infinity);
});

test("the sum of nothing is minus zero, and infinities of both signs have none", () => {
  assert.ok(Object.is(Math.sumPrecise([]), -0));
  assert.ok(Object.is(Math.sumPrecise([-0, 0]), 0));
  assert.ok(Number.isNaN(Math.sumPrecise([Infinity, -Infinity])));
});

test("a sum takes numbers only", () => {
  assert.throws(() => Math.sumPrecise(JSON.parse('[1, "2"]')), TypeError);
});

test("half precision rounds to even, once", () => {
  assert.equal(Math.f16round(SMALLEST_HALF / 2), 0);
  assert.equal(Math.f16round(SMALLEST_HALF * 1.5), 2 * SMALLEST_HALF);
  assert.equal(Math.f16round(LARGEST_HALF + 15.99), LARGEST_HALF);
  assert.equal(Math.f16round(LARGEST_HALF + 16), Infinity);
  // Rounding to a float of 32 bits first would make this one 1
  assert.equal(Math.f16round(1 + 2 ** -11 + 2 ** -40), 1 + 2 ** -10);
});

test("a DataView reads each half that it writes, in both orders of bytes", () => {
  const view = new DataView(new ArrayBuffer(2));
  view.setFloat16(0, -2);
  assert.equal(view.getUint16(0), 0xc0_00);
  assert.equal(view.getFloat16(0), -2);
  view.setFloat16(0, 1.5, true);
  assert.equal(view.getUint16(0, true), 0x3e_00);
  assert.equal(view.getFloat16(0, true), 1.5);
  assert.throws(() => view.getFloat16(1), RangeError);
});
