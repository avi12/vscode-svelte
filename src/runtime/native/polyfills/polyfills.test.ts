import assert from "node:assert/strict";
import { test } from "node:test";
import { compileFunction, createContext, runInContext } from "node:vm";

import { POLYFILLS } from "#es/polyfills.ts";
import { descriptorOf, removeNatives } from "#testing/es/natives.ts";

import { followPolyfillSettings, installPolyfills, largeGlobalsPreamble, pagePolyfills } from "./polyfills.ts";

const SMALL = POLYFILLS.filter(({ module }) => !module.includes("temporal")).flatMap(({ names }) => names);
const DAY_OF_YEAR = 358;

/** What `code` returns as a module of the host has it. */
function runModule(code: string) {
  return compileFunction(`"use strict";${largeGlobalsPreamble(code)}${code}`)();
}

test("an extension that turns them off has what its engine has, until it turns them on", context => {
  const settings = { polyfills: false };
  followPolyfillSettings(settings);
  context.after(() => followPolyfillSettings({}));
  removeNatives(["DisposableStack", "Temporal"]);
  installPolyfills();
  assert.equal(descriptorOf("DisposableStack"), undefined);
  assert.equal(largeGlobalsPreamble("export const now = Temporal.Now.instant();"), "");
  assert.equal(pagePolyfills(), "");

  // The loader changes its options in place
  settings.polyfills = true;
  installPolyfills();
  assert.ok(descriptorOf("DisposableStack"));
  assert.notEqual(largeGlobalsPreamble("export const now = Temporal.Now.instant();"), "");
  assert.notEqual(pagePolyfills(), "");
});

test("a host has every small API, and its modules the large ones without a global", () => {
  // Symbols of the language cannot be taken out
  const removable = SMALL.filter(name => !name.includes("Symbol"));
  removeNatives([...removable, "Temporal", "Float16Array", "Date.prototype.toTemporalInstant"]);
  installPolyfills();
  assert.deepEqual(
    SMALL.filter(name => descriptorOf(name) === undefined),
    []
  );

  const result = runModule(
    [
      "return [",
      '  Temporal.PlainDate.from("2026-12-24").dayOfYear,',
      "  new Float16Array([1.1])[0] === 1.099609375,",
      "  new Date(0).toTemporalInstant().epochMilliseconds,",
      "  new Date(0).toTemporalInstant() instanceof Temporal.Instant",
      "];"
    ].join("\n")
  );
  assert.deepEqual(result, [DAY_OF_YEAR, true, 0, true]);
  assert.deepEqual([typeof globalThis.Temporal, typeof globalThis.Float16Array], ["undefined", "undefined"]);
});

test("a module that binds the name itself, or does not name it, gets nothing", () => {
  assert.equal(largeGlobalsPreamble('import { Temporal } from "temporal-polyfill";'), "");
  assert.equal(largeGlobalsPreamble("return this.Temporal;"), "");
});

test("a page has all of it, `Temporal` as a global that `Intl` formats, from a script that HTML can hold", () => {
  const script = pagePolyfills();
  assert.doesNotMatch(script, /<\/script|<!--|\r/iu);

  const page = createContext({});
  runInContext("delete globalThis.Temporal; delete globalThis.DisposableStack;", page);
  runInContext("delete Date.prototype.toTemporalInstant; delete Map.prototype.getOrInsert;", page);
  runInContext(script, page);
  assert.deepEqual(
    JSON.parse(
      runInContext(
        `JSON.stringify([
          new Intl.DateTimeFormat("en").format(Temporal.PlainDate.from("2026-12-24")),
          new Date(0).toTemporalInstant().epochMilliseconds,
          new Map().getOrInsert("key", 1),
          new DisposableStack().disposed
        ])`,
        page
      )
    ),
    ["12/24/2026", 0, 1, false]
  );
});
