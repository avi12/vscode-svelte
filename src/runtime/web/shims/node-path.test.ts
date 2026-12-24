import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";

import * as shim from "./node-path.ts";
import * as runtimePath from "./path.ts";

const FILES = [
  "",
  ".",
  "a",
  "a/b",
  "/a/b/",
  "/",
  "a/../b",
  "../a",
  "/../a",
  "./a/./b/..",
  "a/b/../../..",
  "/a.b/c.d.e",
  ".bashrc",
  "a.",
  "..",
  "x/y/"
];

test("answers as Node's POSIX path for what a bundle asks", () => {
  for (const file of FILES) {
    assert.equal(shim.normalize(file), path.posix.normalize(file), `normalize ${file}`);
    assert.equal(shim.isAbsolute(file), path.posix.isAbsolute(file), `isAbsolute ${file}`);
    assert.equal(shim.dirname(file), path.posix.dirname(file), `dirname ${file}`);
    assert.equal(shim.basename(file), path.posix.basename(file), `basename ${file}`);
    assert.equal(shim.extname(file), path.posix.extname(file), `extname ${file}`);
    assert.deepEqual(shim.parse(file), path.posix.parse(file), `parse ${file}`);
  }

  assert.equal(shim.normalize("/a//b"), path.posix.normalize("/a//b"));
  assert.equal(shim.basename("/a/b.txt", ".txt"), path.posix.basename("/a/b.txt", ".txt"));
  assert.equal(shim.join("a", "", "../b", "c/"), path.posix.join("a", "", "../b", "c/"));
  assert.equal(shim.join(), ".");
  assert.equal(shim.resolve("/a/b", "../c", "d"), path.posix.resolve("/a/b", "../c", "d"));
  assert.equal(shim.resolve("/a", "/b", "c"), path.posix.resolve("/a", "/b", "c"));
  assert.equal(shim.relative("/a/b/c", "/a/d"), path.posix.relative("/a/b/c", "/a/d"));
  assert.equal(shim.relative("/a", "/a"), path.posix.relative("/a", "/a"));
  assert.equal(
    shim.format({
      dir: "/x",
      name: "f",
      ext: ".js"
    }),
    path.posix.format({
      dir: "/x",
      name: "f",
      ext: ".js"
    })
  );
  assert.equal(shim.sep, "/");
  assert.equal(shim.delimiter, ":");
});

test("is its own `posix`, as Node's is", () => {
  assert.equal(shim.posix.join("a", "b"), "a/b");
  assert.equal(shim.default.posix, shim.posix);
  assert.equal(shim.posix.posix, shim.posix);
});

test("the runtime's `path` has a `posix` for paths from the extension folder", () => {
  assert.equal(runtimePath.posix.basename(runtimePath.posix.dirname("assets/icons/a.svg")), "icons");
});
