import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";

import { discoverEntrypoints, HostTarget } from "#runtime/entrypoints/discover.cjs";

import { entrypointsOf } from "./entrypoints.ts";

function extensionWith({ context, files }: { context: TestContext; files: readonly string[] }) {
  const root = mkdtempSync(path.join(tmpdir(), "vscode-svelte-entrypoints-"));
  context.after(() =>
    rmSync(root, {
      recursive: true,
      force: true
    })
  );
  for (const file of files) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), "");
  }
  return root;
}

test("files and folder indexes are host entrypoints, and folders with a main.ts pages", context => {
  const root = extensionWith({
    context,
    files: [
      "entrypoints/status.ts",
      "entrypoints/view/index.ts",
      "entrypoints/view/main.ts",
      "entrypoints/preview/main.ts",
      "entrypoints/search/index.ts",
      "entrypoints/components/Button.svelte",
      "entrypoints/status.test.ts",
      "entrypoints/env.d.ts",
      "entrypoints/vite.config.ts"
    ]
  });
  const { hosts, pages } = entrypointsOf(root);
  assert.deepEqual(
    hosts.map(({ name, file }) => [name, path.relative(root, file).replaceAll("\\", "/")]),
    [
      ["search", "entrypoints/search/index.ts"],
      ["status", "entrypoints/status.ts"],
      ["view", "entrypoints/view/index.ts"]
    ]
  );
  assert.deepEqual(pages, ["preview", "view"]);
});

test("an extension without the folder has no entrypoints", context => {
  const { hosts, pages } = entrypointsOf(
    extensionWith({
      context,
      files: []
    })
  );
  assert.deepEqual([hosts, pages], [[], []]);
});

test("a file and a folder of one name are reported", context => {
  const root = extensionWith({
    context,
    files: ["entrypoints/view.ts", "entrypoints/view/index.ts"]
  });
  assert.throws(() => entrypointsOf(root), /Two entrypoints are named view/);
});

test("`.node.ts` and `.web.ts` limit an entrypoint to that extension host", context => {
  const root = extensionWith({
    context,
    files: [
      "entrypoints/both.ts",
      "entrypoints/debug.node.ts",
      "entrypoints/files.node.ts",
      "entrypoints/files.web.ts",
      "entrypoints/panel/index.web.ts",
      "entrypoints/debug.node.test.ts"
    ]
  });
  function filesOf(host: (typeof HostTarget)[keyof typeof HostTarget] | undefined) {
    return discoverEntrypoints({
      root,
      folder: "entrypoints",
      pageEntry: "main.ts",
      host
    }).hosts.map(({ file }) => path.relative(path.join(root, "entrypoints"), file).replaceAll("\\", "/"));
  }
  assert.deepEqual(filesOf(HostTarget.NODE), ["both.ts", "debug.node.ts", "files.node.ts"]);
  assert.deepEqual(filesOf(HostTarget.WEB), ["both.ts", "files.web.ts", "panel/index.web.ts"]);
  assert.equal(filesOf(undefined).length, 5);
});

test("an entrypoint for both hosts takes its name from one for a single host", context => {
  const root = extensionWith({
    context,
    files: ["entrypoints/files.ts", "entrypoints/files.web.ts"]
  });
  assert.throws(() => entrypointsOf(root), /Two entrypoints are named files/);
});
