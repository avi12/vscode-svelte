import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync
} from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import * as z from "zod";

import { createExtension } from "./create.ts";

const REPOSITORY = fileURLToPath(new URL("../../..", import.meta.url));
const CLI = path.join(REPOSITORY, "src", "cli.ts");
const TSC = path.join(REPOSITORY, "node_modules", "typescript", "lib", "tsc.js");
const EXAMPLE_MODULES = path.join(REPOSITORY, "examples", "counter-view", "node_modules");
// Under the repository's own ignored folder, so the dependencies of an example resolve without a network
const SCRATCH = path.join(REPOSITORY, ".verify");
mkdirSync(SCRATCH, { recursive: true });
const parent = mkdtempSync(path.join(SCRATCH, "create-"));
after(() =>
  rmSync(parent, {
    recursive: true,
    force: true
  })
);

function linkPackage({ from, to }: { from: string; to: string }) {
  mkdirSync(path.dirname(to), { recursive: true });
  symlinkSync(realpathSync(from), to, "junction");
}

/** Links the dependencies an example already has, each package by its real path. */
function linkDependencies(root: string) {
  for (const entry of readdirSync(EXAMPLE_MODULES).filter(name => !name.startsWith("."))) {
    const names = entry.startsWith("@")
      ? readdirSync(path.join(EXAMPLE_MODULES, entry)).map(name => `${entry}/${name}`)
      : [entry];
    for (const name of names) {
      linkPackage({
        from: path.join(EXAMPLE_MODULES, name),
        to: path.join(root, "node_modules", name)
      });
    }
  }
}

function node({ args, cwd }: { args: string[]; cwd: string }) {
  return spawnSync(process.execPath, ["--no-warnings", ...args], {
    cwd,
    encoding: "utf8"
  });
}

test("scaffolds the minimal extension with its names filled in", () => {
  const root = createExtension({
    name: "my-first-ext",
    parent,
    version: "1.2.3"
  });
  const text = readFileSync(path.join(root, "package.json"), "utf8");
  const manifest = z.object({ name: z.string() }).parse(JSON.parse(text));
  assert.equal(manifest.name, "my-first-ext");
  assert.match(text, /"myFirstExt\.hello"/u);
  assert.match(text, /"vscode-svelte": "\^1\.2\.3"/u);
  assert.doesNotMatch(readFileSync(path.join(root, "entrypoints", "main", "index.ts"), "utf8"), /__/u);
  for (const file of [".gitignore", ".vscodeignore", "vscode-svelte.config.ts", "entrypoints/main/App.svelte"]) {
    assert.ok(existsSync(path.join(root, file)), file);
  }
});

test("refuses a bad name and an existing folder", () => {
  assert.throws(
    () =>
      createExtension({
        name: "Bad Name",
        parent,
        version: "1.0.0"
      }),
    /not a name/u
  );
  assert.throws(
    () =>
      createExtension({
        name: "my-first-ext",
        parent,
        version: "1.0.0"
      }),
    /already exists/u
  );
});

test("the scaffold type-checks and builds offline", () => {
  const { status, stderr } = node({
    args: [CLI, "create", "built-ext"],
    cwd: parent
  });
  assert.equal(status, 0, stderr);
  const root = path.join(parent, "built-ext");
  linkDependencies(root);
  const checked = node({
    args: [TSC, "-p", "tsconfig.json"],
    cwd: root
  });
  assert.equal(checked.status, 0, checked.stdout);
  const built = node({
    args: [CLI, "build"],
    cwd: root
  });
  assert.equal(built.status, 0, built.stderr);
  assert.ok(existsSync(path.join(root, "out", "extension.cjs")));
});
