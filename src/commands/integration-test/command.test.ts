import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";

import { DEFAULT_TESTS_FILE, runIntegrationTests } from "./command.ts";

type Options = Parameters<NonNullable<Parameters<typeof runIntegrationTests>[0]["runTests"]>>[0];

function extensionFolder(context: TestContext) {
  const root = mkdtempSync(path.join(tmpdir(), "vscode-svelte-integration-"));
  context.after(() =>
    rmSync(root, {
      recursive: true,
      force: true
    })
  );
  return root;
}

function addTests(root: string) {
  mkdirSync(path.join(root, "test"));
  writeFileSync(path.join(root, DEFAULT_TESTS_FILE), "exports.run = async () => {};\n");
}

test("the tests run after the build, in a profile of their own that is removed afterwards", async context => {
  const root = extensionFolder(context);
  addTests(root);
  const steps: string[] = [];
  let given: Options | undefined;
  const status = await runIntegrationTests({
    root,
    tests: DEFAULT_TESTS_FILE,
    version: "1.105.0",
    build: async () => steps.push("build"),
    async runTests(options) {
      steps.push("run");
      given = options;
      return 0;
    }
  });

  assert.equal(status, 0);
  assert.deepEqual(steps, ["build", "run"]);
  assert.equal(given?.extensionDevelopmentPath, root);
  assert.equal(given?.extensionTestsPath, path.join(root, DEFAULT_TESTS_FILE));
  assert.equal(given?.version, "1.105.0");
  const folders = (given?.launchArgs ?? []).flatMap(argument => {
    const [flag, folder] = argument.split("=");
    return folder === undefined
      ? []
      : [
          {
            flag,
            folder
          }
        ];
  });
  assert.deepEqual(
    folders.map(({ flag }) => flag),
    ["--user-data-dir", "--extensions-dir"]
  );
  for (const { folder } of folders) {
    assert.ok(folder.startsWith(tmpdir()), folder);
    assert.equal(existsSync(path.dirname(folder)), false);
  }
});

test("a missing tests entry fails before building", async context => {
  let isBuilt = false;
  await assert.rejects(
    runIntegrationTests({
      root: extensionFolder(context),
      tests: DEFAULT_TESTS_FILE,
      build: async () => (isBuilt = true),
      runTests: async () => 0
    }),
    /No tests at/
  );
  assert.equal(isBuilt, false);
});

test("a failed build runs no tests", async context => {
  const root = extensionFolder(context);
  addTests(root);
  let isRun = false;
  await assert.rejects(
    runIntegrationTests({
      root,
      tests: DEFAULT_TESTS_FILE,
      build: () => Promise.reject(new Error("broken")),
      async runTests() {
        isRun = true;
        return 0;
      }
    }),
    /broken/
  );
  assert.equal(isRun, false);
});
