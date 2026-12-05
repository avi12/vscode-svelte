import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";

import { MANIFEST_FILE } from "#shared/manifest/manifest.ts";

const CLI = fileURLToPath(new URL("../cli.ts", import.meta.url));

/** A command line run. */
interface Run {
  context: TestContext;
  /** The command line's arguments. */
  args: readonly string[];
}

/** Runs the command line in an empty folder, which is no extension folder. */
function run({ context, args }: Run) {
  const folder = mkdtempSync(path.join(tmpdir(), "vscode-svelte-cli-"));
  context.after(() =>
    rmSync(folder, {
      recursive: true,
      force: true
    })
  );
  return {
    folder,
    // Without Node's own warnings, which the surrounding environment may trigger
    ...spawnSync(process.execPath, ["--no-warnings", CLI, ...args], {
      cwd: folder,
      encoding: "utf8"
    })
  };
}

test("a call without a known command prints the usage, without a configuration", context => {
  for (const args of [[], ["deploy"], ["dev", "--unknown"]]) {
    const { status, stderr } = run({
      context,
      args
    });
    assert.equal(status, 1);
    assert.match(stderr, /^Usage: vscode-svelte/);
  }
});

test("a command outside an extension folder names the missing manifest", context => {
  const { folder, status, stderr } = run({
    context,
    args: ["dev"]
  });
  assert.equal(status, 1);
  assert.equal(stderr.trim(), `No ${MANIFEST_FILE} in ${folder}; run it in the extension folder`);
});
