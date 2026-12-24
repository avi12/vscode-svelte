import assert from "node:assert/strict";
import { test } from "node:test";

import { importHostVite } from "#shared/vite/own-vite.ts";
import { activateInNode, activateInWeb, buildFixture, extensionFixture } from "#testing/build/built-extension.ts";

import { isSloppyOnly } from "./sloppy-code.ts";

const DEPENDENCY = [
  "// Written before ES modules",
  "fixtureImplicit = 5;",
  'var other = require("./other");',
  "exports.implicit = fixtureImplicit;",
  "exports.receiver = (function () { return typeof this; })();",
  "with ({ inner: 1 }) { exports.inner = inner; }",
  "exports.other = other;",
  'exports.mode = process.env.NODE_ENV === "production" ? "production" : "development";',
  ""
].join("\n");

test("a module with many comments ahead of its code is judged at once", async () => {
  const vite = await importHostVite();
  const comments = "/* eslint-disable */\n".repeat(200);
  assert.deepEqual(
    ['"use strict"; undeclared = 1;', "undeclared = 1;", "export const own = 1;"].map(code =>
      isSloppyOnly({
        vite,
        code: comments + code
      })
    ),
    [false, true, false]
  );
});

test("the project's code is strict in both host bundles, and a dependency that needs sloppy mode runs", async context => {
  const root = extensionFixture({
    context,
    files: {
      "node_modules/sloppy/package.json": '{ "name": "sloppy", "main": "./index.js" }',
      "node_modules/sloppy/index.js": DEPENDENCY,
      "node_modules/sloppy/other.js": 'module.exports = "bundled";\n',
      "entrypoints/main.ts": [
        'import sloppy, { implicit } from "sloppy";',
        "function receiver(this: unknown) { return typeof this; }",
        "function frozen() {",
        '  try { Reflect.get(globalThis, "Object").freeze({ value: 1 }).value = 2; return "no throw"; }',
        '  catch { return "throws"; }',
        "}",
        "export default {",
        '  kind: "extension",',
        "  activate: () => [receiver(), frozen(), implicit, sloppy.receiver, sloppy.inner, sloppy.other, sloppy.mode]",
        "};",
        ""
      ].join("\n")
    }
  });
  await buildFixture({ root });
  const value = ["undefined", "throws", 5, "object", 1, "bundled"];
  assert.deepEqual(await activateInNode({ root }), {
    value: [...value, process.env["NODE_ENV"] === "production" ? "production" : "development"],
    errors: []
  });
  assert.deepEqual(await activateInWeb(root), {
    value: [...value, "production"],
    errors: []
  });
});

test("only CommonJS that strict mode would break counts as sloppy", async () => {
  const vite = await importHostVite();
  for (const [code, isSloppy] of [
    ["leaked = 1;", true],
    ["for (key in {}) {}", true],
    ["({ found } = {});", true],
    ["counter++;", true],
    ["var octal = 010;", true],
    ["var root = (function () { return this; })();", true],
    ["(function (root) { root.own = this; }).call(this, exports);", false],
    ["(function () { var later = function () { return this; }; })();", false],
    ["/* licence */ 'use strict'; leaked = 1;", false],
    ["var own; own = 1; exports.own = own; module.exports = own;", false],
    ["function own() {} own = 1; try {} catch (caught) { caught = 2; }", false],
    ["Promise = function () {};", false],
    ["leaked = 1; export default 1;", false],
    ["it does not parse", false]
  ] as const) {
    assert.equal(
      isSloppyOnly({
        vite,
        code
      }),
      isSloppy,
      code
    );
  }
});
