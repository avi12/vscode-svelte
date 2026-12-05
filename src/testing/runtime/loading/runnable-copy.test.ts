import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { runnableCopy } from "#runtime/native/runnable-copy.cjs";

test("a binary is copied once per build, removing the older copy", context => {
  const folder = mkdtempSync(path.join(tmpdir(), "runnable-copy-"));
  context.after(() =>
    rmSync(folder, {
      recursive: true,
      force: true
    })
  );
  const binary = path.join(folder, "server.exe");
  function copy() {
    return runnableCopy({
      binary,
      folder: path.join(folder, "copies")
    });
  }
  writeFileSync(binary, "one");

  const first = copy();
  assert.equal(copy(), first);
  writeFileSync(binary, "two builds");

  assert.notEqual(copy(), first);
  assert.equal(existsSync(first), false);
});
