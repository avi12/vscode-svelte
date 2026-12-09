import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";

import { runIntegrationTests } from "./command.ts";
import { DEFAULT_TESTS_FILE } from "./defaults.ts";

type Tests = Parameters<typeof runIntegrationTests>[0];
type Options = Parameters<NonNullable<Tests["runTests"]>>[0];
type ToolRun = Parameters<NonNullable<Tests["runTool"]>>[0];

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
  writeFileSync(path.join(root, "package.json"), "{}");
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
    ["--user-data-dir", "--extensions-dir", "--shared-data-dir"]
  );
  // Portable mode keeps what no argument names, and takes its user data from inside its folder
  const portable = given?.extensionTestsEnv?.["VSCODE_PORTABLE"] ?? "";
  assert.equal(folders[0]?.folder, path.join(portable, "user-data"));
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

/** What the desktop run was given, with the dependencies' installation. */
async function launched({ root, ...given }: Partial<Tests> & { root: string }) {
  const installs: string[][] = [];
  let options: Options | undefined;
  await runIntegrationTests({
    root,
    async build() {},
    async runVSCodeCommand(args) {
      installs.push([...args]);
      return {
        stdout: "",
        stderr: ""
      };
    },
    async runTests(run) {
      options = run;
      assert.ok(existsSync(run.extensionTestsPath), run.extensionTestsPath);
      return 0;
    },
    ...given
  });
  return {
    installs,
    options
  };
}

test("the workspace opens first and the passed arguments come last", async context => {
  const root = extensionFolder(context);
  addTests(root);
  mkdirSync(path.join(root, "fixture"));
  const { installs, options } = await launched({
    root,
    workspace: "fixture",
    args: ["--locale=fr"]
  });

  assert.equal(options?.launchArgs?.[0], path.join(root, "fixture"));
  assert.equal(options?.launchArgs?.at(-1), "--locale=fr");
  assert.ok(options?.launchArgs?.includes("--disable-extensions"));
  assert.deepEqual(installs, []);
  await assert.rejects(
    launched({
      root,
      workspace: "absent"
    }),
    /No workspace at/
  );
});

test("the dependencies are installed into the temporary folder, and stay enabled", async context => {
  const root = extensionFolder(context);
  addTests(root);
  writeFileSync(path.join(root, "package.json"), '{ "extensionDependencies": ["vscode.git", "pub.dependency"] }');
  const { installs, options } = await launched({ root });
  const [install = []] = installs;

  assert.deepEqual(install.slice(0, 2), ["--install-extension", "pub.dependency"]);
  assert.ok(!install.includes("vscode.git"));
  assert.ok(install.some(argument => argument.startsWith("--extensions-dir=")));
  assert.ok(!options?.launchArgs?.includes("--disable-extensions"));
});

test("a TypeScript entry is compiled for the run and removed after it", async context => {
  const root = extensionFolder(context);
  writeFileSync(path.join(root, "package.json"), "{}");
  mkdirSync(path.join(root, "test"));
  writeFileSync(path.join(root, "test/value.ts"), "export const value: number = 1;\n");
  writeFileSync(
    path.join(root, "test/index.ts"),
    'import { value } from "./value.ts";\nexport async function run(): Promise<number> {\n  return value;\n}\n'
  );
  const { options } = await launched({ root });

  assert.equal(options?.extensionTestsPath, path.join(root, "out/vscode-svelte-tests/index.cjs"));
  assert.equal(existsSync(path.join(root, "out/vscode-svelte-tests")), false);
});

/** A stand-in package that installs `command`. */
function addTool({ root, name, command }: { root: string; name: string; command: string }) {
  const folder = path.join(root, "node_modules", name);
  mkdirSync(folder, { recursive: true });
  const bin = {
    [command]: "bin.mjs"
  };
  writeFileSync(path.join(folder, "package.json"), JSON.stringify({ bin }));
  return path.join(folder, "bin.mjs");
}

test("a .vscode-test configuration runs in @vscode/test-cli, unless --tests names a file", async context => {
  const root = extensionFolder(context);
  addTests(root);
  writeFileSync(path.join(root, ".vscode-test.mjs"), "export default [];\n");
  await assert.rejects(
    runIntegrationTests({
      root,
      async build() {}
    }),
    /@vscode\/test-cli is not installed/
  );
  const script = addTool({
    root,
    name: "@vscode/test-cli",
    command: "vscode-test"
  });
  let run: ToolRun | undefined;
  await runIntegrationTests({
    root,
    version: "insiders",
    args: ["--label", "unit"],
    async build() {},
    async runTool(given) {
      run = given;
      return 0;
    }
  });
  assert.deepEqual(run, {
    root,
    script,
    args: ["--code-version", "insiders", "--label", "unit"]
  });

  const { options } = await launched({
    root,
    tests: DEFAULT_TESTS_FILE
  });
  assert.equal(options?.extensionTestsPath, path.join(root, DEFAULT_TESTS_FILE));
});

test("web tests are compiled and run in @vscode/test-web with the dependencies and the folder", async context => {
  const root = extensionFolder(context);
  addTests(root);
  writeFileSync(path.join(root, "package.json"), '{ "extensionDependencies": ["pub.dependency"] }');
  mkdirSync(path.join(root, "fixture"));
  const script = addTool({
    root,
    name: "@vscode/test-web",
    command: "vscode-test-web"
  });
  let run: ToolRun | undefined;
  await runIntegrationTests({
    root,
    isWeb: true,
    workspace: "fixture",
    args: ["--browser=firefox"],
    async build() {},
    async runTool(given) {
      run = given;
      return 0;
    }
  });

  assert.equal(run?.script, script);
  assert.deepEqual(run?.args, [
    "--headless",
    `--extensionDevelopmentPath=${root}`,
    `--extensionTestsPath=${path.join(root, "out/vscode-svelte-tests/index.cjs")}`,
    "--extensionId=pub.dependency",
    "--browser=firefox",
    path.join(root, "fixture")
  ]);
});
