import assert from "node:assert/strict";
import { existsSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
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

test("a copy another process put in place first is used, not an error", context => {
  const folder = mkdtempSync(path.join(tmpdir(), "runnable-copy-"));
  context.after(() =>
    rmSync(folder, {
      recursive: true,
      force: true
    })
  );
  const binary = path.join(folder, "server.exe");
  writeFileSync(binary, "one");
  const copies = path.join(folder, "copies");

  const copy = runnableCopy({
    binary,
    folder: copies,
    rename(partial, target) {
      // The other process wins the race, and Windows refuses to replace what runs
      renameSync(partial, target);
      throw Object.assign(new Error("EPERM"), { code: "EPERM" });
    }
  });

  assert.equal(existsSync(copy), true);
  assert.equal(existsSync(`${copy}.${process.pid}`), false);
});

test("a rename that fails with no copy in place still fails", context => {
  const folder = mkdtempSync(path.join(tmpdir(), "runnable-copy-"));
  context.after(() =>
    rmSync(folder, {
      recursive: true,
      force: true
    })
  );
  const binary = path.join(folder, "server.exe");
  writeFileSync(binary, "one");

  assert.throws(
    () =>
      runnableCopy({
        binary,
        folder: path.join(folder, "copies"),
        rename() {
          throw new Error("EPERM");
        }
      }),
    /EPERM/
  );
});
