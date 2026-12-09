// What an extension's host modules import of the library is compiled by `dev`, which takes no CommonJS file

import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";

/** The folders of what an extension's host code may import. */
const FOLDERS = ["web", "webview", "entrypoint", "i18n", "lib", "native", "pade"];
const COMMON_JS_IMPORT = /^import (?!type )[^;]*?from "[^"]+\.cjs";/mu;

test("no module a host imports of the library imports a CommonJS file", async () => {
  const found: string[] = [];
  for (const folder of FOLDERS) {
    const root = new URL(`../../../${folder}/`, import.meta.url);
    for (const name of await readdir(root, { recursive: true })) {
      const isModule = name.endsWith(".ts") && !name.endsWith(".test.ts");
      const text = isModule ? await readFile(new URL(name.replaceAll("\\", "/"), root), "utf8") : "";
      if (COMMON_JS_IMPORT.test(text)) {
        found.push(`${folder}/${name}`);
      }
    }
  }

  assert.deepEqual(found, []);
});
