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

/** A preload that writes the URL of each module the command line loads to stderr, one per line, after `LOADED:`. */
const LOG_LOADS = [
  'import { registerHooks } from "node:module";',
  "registerHooks({",
  "  resolve(specifier, context, next) {",
  "    const result = next(specifier, context);",
  '    process.stderr.write("LOADED:" + result.url + "\\n");',
  "    return result;",
  "  }",
  "});"
].join("\n");

function loadedModules(stderr: string) {
  return stderr
    .split("\n")
    .filter(line => line.startsWith("LOADED:"))
    .map(line => line.slice("LOADED:".length));
}

test("a command line that fails before any command runs loads none of the commands' modules", context => {
  const folder = mkdtempSync(path.join(tmpdir(), "vscode-svelte-cli-"));
  context.after(() =>
    rmSync(folder, {
      recursive: true,
      force: true
    })
  );
  const { stderr } = spawnSync(
    process.execPath,
    ["--no-warnings", `--import=data:text/javascript,${encodeURIComponent(LOG_LOADS)}`, CLI, "deploy"],
    {
      cwd: folder,
      encoding: "utf8"
    }
  );
  const loaded = loadedModules(stderr);
  assert.ok(loaded.some(url => url.endsWith("/src/cli.ts")));
  const commandModules = loaded.filter(url =>
    /\/src\/(commands\/(build|create|publish|web-dev|integration-test\/command)|runtime\/native)/.test(url)
  );
  assert.deepEqual(commandModules, []);
});
