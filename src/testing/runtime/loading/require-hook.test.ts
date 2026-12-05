import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import Module, { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { hookRequire } from "#runtime/require-hook.cjs";

const SPECIFIER = "vscode";
const API = Object.freeze({ isLive: true });
/** A module that requires `vscode` whenever it is asked to. */
const REQUIRING_SOURCE = `module.exports = () => require("${SPECIFIER}");`;
const REAL = { isReal: true };
/** Node's module class, whose loader function the hook patches. */
const loader: { _load(...args: unknown[]): unknown } = Object(Module);

/** A workspace with the extension in `extension`, dependencies hoisted and local, and another extension beside it. */
function createWorkspace() {
  const folder = mkdtempSync(path.join(tmpdir(), "vscode-svelte-require-"));
  function file({ name, content }: { name: string; content: string }) {
    const target = path.join(folder, name);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
    return target;
  }
  file({
    name: `node_modules/${SPECIFIER}/index.js`,
    content: `module.exports = ${JSON.stringify(REAL)};`
  });
  function requiringFile(name: string) {
    return file({
      name,
      content: REQUIRING_SOURCE
    });
  }
  const requiring = {
    hoisted: requiringFile("node_modules/.bun/client/node_modules/client/index.js"),
    local: requiringFile("extension/node_modules/client/index.js"),
    source: requiringFile("extension/lib/index.js"),
    otherExtension: requiringFile("other/node_modules/client/index.js")
  };
  return {
    folder,
    root: path.join(folder, "extension"),
    /** What each file's require of `vscode` answers. */
    answers() {
      const require = createRequire(import.meta.url);
      return Object.fromEntries(
        Object.entries(requiring).map(([name, target]) => {
          const requireVscode: () => unknown = require(target);
          return [name, requireVscode()];
        })
      );
    }
  };
}

test("only the extension's own dependencies get the live API, until the hook is removed", context => {
  const workspace = createWorkspace();
  context.after(() =>
    rmSync(workspace.folder, {
      recursive: true,
      force: true
    })
  );
  const original = loader._load;
  const unhook = hookRequire({
    root: workspace.root,
    specifier: SPECIFIER,
    api: API
  });
  const hooked = workspace.answers();
  assert.equal(hooked["hoisted"], API);
  assert.equal(hooked["local"], API);
  assert.deepEqual(hooked["source"], REAL);
  assert.deepEqual(hooked["otherExtension"], REAL);

  unhook();
  assert.equal(loader._load, original);
  assert.deepEqual(workspace.answers()["local"], REAL);
});

test("removing the hook keeps a later patch, and stops answering through it", context => {
  const workspace = createWorkspace();
  context.after(() =>
    rmSync(workspace.folder, {
      recursive: true,
      force: true
    })
  );
  const original = loader._load;
  context.after(() => {
    loader._load = original;
  });
  const unhook = hookRequire({
    root: workspace.root,
    specifier: SPECIFIER,
    api: API
  });
  const hook = loader._load;
  function later(...args: unknown[]) {
    return hook(...args);
  }
  loader._load = later;

  unhook();
  assert.equal(loader._load, later);
  assert.deepEqual(workspace.answers()["local"], REAL);
});
