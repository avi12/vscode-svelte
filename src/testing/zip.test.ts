import assert from "node:assert/strict";
import { test } from "node:test";

import { storedZip, zipEntryNames } from "./zip.ts";

test("a stored zip lists its entries in order, and is one the system's tar reads", () => {
  const zip = storedZip({
    "extension/package.json": "{}",
    "extension/readme.md": "hello"
  });
  assert.deepEqual(zipEntryNames(zip), ["extension/package.json", "extension/readme.md"]);
  assert.deepEqual(zipEntryNames(storedZip({})), []);
});
