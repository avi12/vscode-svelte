import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

import { removeNatives } from "#testing/es/natives.ts";

import { install as installIsError } from "./is-error.ts";
import { install as installPromiseTry } from "./promise-try.ts";
import { install as installEscape } from "./regexp-escape.ts";

removeNatives(["Error.isError", "Promise.try", "RegExp.escape"]);
installIsError();
installPromiseTry();
installEscape();

test("an escaped text matches itself wherever it is put", () => {
  for (const text of ["a.b*c", "0", "[x]", "\\d", "a-z", "\n\t ", "/", "", "\u2028", "\uD800", "50% & more"]) {
    assert.match(text, new RegExp(`^${RegExp.escape(text)}$`, "u"));
    assert.match(text, new RegExp(`^(?:${RegExp.escape(text)})$`, "v"));
  }

  // A digit at the start would go on with a reference in front of it, a letter with a control character
  assert.equal(RegExp.escape("1a"), String.raw`\x31a`);
  // These two are an s and a K where case is ignored, but no letters of ASCII
  assert.equal(RegExp.escape("\u017F"), "\u017F");
  assert.equal(RegExp.escape("\u212A"), "\u212A");
  assert.throws(() => RegExp.escape(JSON.parse("1")), TypeError);
});

test("a promise is made of a function that returns, throws or is asynchronous", async () => {
  assert.equal(await Promise.try((first: number, second: number) => first + second, 1, 2), 3);
  await assert.rejects(
    Promise.try(() => {
      throw new RangeError("thrown");
    }),
    RangeError
  );
  await assert.rejects(
    Promise.try(() => Promise.reject(new RangeError("rejected"))),
    RangeError
  );
});

test("an error is one of any realm, and nothing that only looks like one", () => {
  const foreign: unknown = runInNewContext("new TypeError('foreign')");
  const disguised = Object.assign(new Error("tagged"), { [Symbol.toStringTag]: "Object" });
  class OwnError extends Error {}
  assert.deepEqual([foreign, disguised, new OwnError(), new DOMException("x")].map(Error.isError), [
    true,
    true,
    true,
    true
  ]);
  const fakes = [Object.create(Error.prototype), { [Symbol.toStringTag]: "Error" }, new Proxy(new Error("x"), {}), "x"];
  assert.deepEqual(fakes.map(Error.isError), [false, false, false, false]);
});
