import assert from "node:assert/strict";
import { test } from "node:test";

import { functionImportsOf } from "./function-imports.ts";

const CODE = `__vite_ssr_exportName__("exposed", () => __vite_ssr_import_0__.a);const __vite_ssr_import_0__ = await __vite_ssr_import__("/project/dep.js", {"importedNames":["a"]});const __vite_ssr_import_1__ = await __vite_ssr_import__("/project/all.js");const __vite_ssr_import_2__ = await __vite_ssr_import__("node:fs", {"importedNames":["fs"]});
const later = await __vite_ssr_dynamic_import__("/project/later.js");
const computed = __vite_ssr_dynamic_import__(name);`;

test("finds the static imports in order, with or without their meta", () => {
  assert.deepEqual(
    functionImportsOf({
      code: CODE,
      isDynamic: false
    }),
    ["/project/dep.js", "/project/all.js", "node:fs"]
  );
});

test("finds the dynamic imports that name their module, and not the computed one", () => {
  assert.deepEqual(
    functionImportsOf({
      code: CODE,
      isDynamic: true
    }),
    ["/project/later.js"]
  );
});

test("reads a specifier with an escaped quote or a Windows path", () => {
  const code = String.raw`await __vite_ssr_import__("C:/work/a \"b\".ts", {});`;
  assert.deepEqual(
    functionImportsOf({
      code,
      isDynamic: false
    }),
    ['C:/work/a "b".ts']
  );
});
