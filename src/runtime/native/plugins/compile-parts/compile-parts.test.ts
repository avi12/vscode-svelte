import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { viteConfigOf } from "./container.cjs";
import { digestOf, isFile, writeStub } from "./file-io.cjs";
import { sha256Hex } from "./hash.cjs";
import { applyEdits, editOf } from "./import-edits.cjs";
import { slashed, splitQuery } from "./module-ids.cjs";
import { isStub, STUB_SUFFIX, stubNameOf } from "./stub-names.cjs";

test("hashes text as SHA-256 in hex", () => {
  assert.equal(sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("slashes a path and splits an id at its first query mark", () => {
  assert.equal(slashed(String.raw`a\b\c`), "a/b/c");
  assert.deepEqual(splitQuery("a.css?inline&x=1?y"), ["a.css", "inline&x=1?y"]);
  assert.deepEqual(splitQuery("a.css"), ["a.css", ""]);
});

test("names a stub by the head of its id's digest and tells a stub by its suffix", () => {
  const name = stubNameOf("\0virtual:word");
  assert.equal(name, sha256Hex("\0virtual:word").slice(0, 16) + STUB_SUFFIX);
  assert.ok(isStub(`/x/${name}`));
  assert.ok(!isStub("/x/a.ts"));
});

test("rewrites static and dynamic specifiers by position, from the end", () => {
  const code = `import a from "x";\nimport("y");`;
  const edits = [
    editOf({
      start: 15,
      end: 16,
      isDynamic: false,
      target: "/s/a"
    }),
    editOf({
      start: 26,
      end: 29,
      isDynamic: true,
      target: "/s/b"
    }),
    undefined
  ];
  assert.equal(
    applyEdits({
      code,
      edits
    }),
    `import a from "/s/a";\nimport("/s/b");`
  );
});

test("the pages' config scopes no CSS modules and bundles nothing; the host's is kept as written", () => {
  const host = viteConfigOf({
    written: {
      root: "r"
    },
    isPages: false,
    root: "/base"
  });
  assert.deepEqual(host, {
    root: "r",
    configFile: false
  });
  const pages = viteConfigOf({
    written: {},
    isPages: true,
    root: "/base"
  });
  assert.equal(pages.root, "/base");
  assert.equal(pages.css?.modules, false);
  assert.deepEqual(pages.optimizeDeps, {
    noDiscovery: true,
    include: []
  });
});

test("reads files from disk: whether a path is a file, its digest, and a stub that holds an id", async context => {
  const folder = await mkdtemp(path.join(tmpdir(), "parts-"));
  context.after(() =>
    rm(folder, {
      recursive: true,
      force: true
    })
  );
  const file = path.join(folder, "a.txt");
  await writeFile(file, "one");
  assert.ok(isFile(file));
  assert.ok(!isFile(folder));
  assert.ok(!isFile("relative.txt"));
  assert.equal(await digestOf(file), sha256Hex("one"));
  assert.equal(await digestOf(path.join(folder, "missing")), sha256Hex(""));
  const stub = await writeStub({
    stubFolder: folder,
    id: "virtual:x"
  });
  assert.equal(await readFile(stub, "utf8"), "virtual:x");
  assert.ok(stub.endsWith(stubNameOf("virtual:x")));
});
