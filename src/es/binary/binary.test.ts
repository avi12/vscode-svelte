import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { test } from "node:test";

import { removeNatives } from "#testing/es/natives.ts";

import { install as installBase64 } from "./base64.ts";
import { install as installHex } from "./hex.ts";

const BYTES = 256;
/** Longer than the pieces that an encoder makes its text of. */
const MANY = 100_000;

removeNatives([
  "Uint8Array.fromBase64",
  "Uint8Array.prototype.setFromBase64",
  "Uint8Array.prototype.toBase64",
  "Uint8Array.fromHex",
  "Uint8Array.prototype.setFromHex",
  "Uint8Array.prototype.toHex"
]);
installBase64();
installHex();

test("bytes come back from both texts, which are those that Node's Buffer writes", () => {
  for (const length of [0, 1, 2, 3, BYTES, MANY]) {
    const bytes = Uint8Array.from({ length }, (_, i) => i % BYTES);
    const buffer = Buffer.from(bytes);
    assert.equal(bytes.toBase64(), buffer.toString("base64"));
    assert.equal(
      bytes.toBase64({
        alphabet: "base64url",
        omitPadding: true
      }),
      buffer.toString("base64url")
    );
    assert.equal(bytes.toHex(), buffer.toString("hex"));
    assert.deepEqual(Uint8Array.fromBase64(bytes.toBase64()), bytes);
    assert.deepEqual(Uint8Array.fromHex(bytes.toHex()), bytes);
  }
});

test("white space is skipped and anything else is refused", () => {
  assert.deepEqual([...Uint8Array.fromBase64(" A Q\n==\t")], [1]);
  for (const text of ["A", "AQ=", "AQ==A", "A-__", "=", "AQ=A", "AQID!"]) {
    assert.throws(() => Uint8Array.fromBase64(text), SyntaxError, text);
  }

  for (const text of ["0", "0g", " 00"]) {
    assert.throws(() => Uint8Array.fromHex(text), SyntaxError, text);
  }
});

test("the last group of base64 is read as asked", () => {
  assert.throws(() => Uint8Array.fromBase64("AQ", { lastChunkHandling: "strict" }), SyntaxError);
  assert.throws(() => Uint8Array.fromBase64("AR==", { lastChunkHandling: "strict" }), SyntaxError);
  assert.deepEqual([...Uint8Array.fromBase64("AR==")], [1]);
  assert.deepEqual([...Uint8Array.fromBase64("AQIDAQ", { lastChunkHandling: "stop-before-partial" })], [1, 2, 3]);
});

test("an array takes as many bytes as it has room for, and those before a mistake", () => {
  const bytes = new Uint8Array(4);
  assert.deepEqual(bytes.setFromBase64("AQIDBAUG"), {
    read: 4,
    written: 3
  });
  // What follows once the array is full is not looked at
  assert.deepEqual(new Uint8Array(3).setFromBase64("AQID!"), {
    read: 4,
    written: 3
  });
  bytes.fill(0);
  assert.throws(() => bytes.setFromBase64("AQID!"), SyntaxError);
  assert.deepEqual([...bytes], [1, 2, 3, 0]);
  assert.deepEqual(bytes.setFromHex("0405060708"), {
    read: 8,
    written: 4
  });
});

test("only a text is decoded, and only an Uint8Array encodes itself", () => {
  const { toHex } = Uint8Array.prototype;
  assert.throws(() => Uint8Array.fromHex(JSON.parse("10")), TypeError);
  assert.throws(() => toHex.call(JSON.parse("[1]")), TypeError);
});
