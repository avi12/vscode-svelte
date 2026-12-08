// `vscode-svelte test`: builds the extension and runs its integration tests, in a VS Code of their own, in the runner
// `.vscode-test.*` configures, or in a web extension host
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";

import type { runTests, runVSCodeCommand } from "@vscode/test-electron";
import * as z from "zod";

import { HostTarget } from "#runtime/entrypoints/discover.cjs";
import { isolatedVscode } from "#shared/isolated-vscode.ts";
import { readManifest } from "#shared/manifest/manifest.ts";

import { COMPILED_TESTS_FOLDER, compileTests } from "./compile.ts";
import { runTool, TestTool, toolScript } from "./tools.ts";

/** The tests' entry when `--tests` names none: a module that exports `run()`. */
export const DEFAULT_TESTS_FILE = "test/index.cjs";
const DEFAULT_TYPESCRIPT_TESTS_FILE = "test/index.ts";
/** The configurations of `@vscode/test-cli`, as it looks them up. */
const CONFIG_FILES = [".vscode-test.js", ".vscode-test.cjs", ".vscode-test.mjs", ".vscode-test.json"];
const TYPESCRIPT_FILE = /\.[cm]?tsx?$/u;
const WORKSPACE_FILE_EXTENSION = ".code-workspace";
/** Where downloaded VS Code builds are kept: outside the extension folder, so no package ships them. */
const CACHE_FOLDER = path.join(homedir(), ".cache", "vscode-svelte", "vscode-test");
/** The publisher of the extensions VS Code comes with, which no marketplace installs. */
const BUILT_IN_PREFIX = "vscode.";
/** VS Code may hold a file of its profile for a moment after it ends. */
const REMOVAL_RETRIES = 3;

const dependenciesSchema = z.object({ extensionDependencies: z.array(z.string()).optional() });

/** What {@link runIntegrationTests} runs. */
interface IntegrationTests {
  /** The extension folder. */
  root: string;
  /** The tests' entry, relative to the extension folder or absolute. */
  tests?: string | undefined;
  /** The VS Code version to download; the latest stable one when absent. In a web host, `stable` or `insiders`. */
  version?: string | undefined;
  /** The folder or `.code-workspace` file the tests run in. */
  workspace?: string | undefined;
  /** More arguments for what runs the tests: VS Code, `vscode-test` or `vscode-test-web`. */
  args?: readonly string[];
  /** Whether the tests run in a web extension host. */
  isWeb?: boolean;
  /** Builds the extension, which the tests run against. */
  build: () => Promise<unknown>;
  runTests?: typeof runTests;
  runVSCodeCommand?: typeof runVSCodeCommand;
  runTool?: typeof runTool;
}

/** Loaded on demand, so the other commands never pay for it. */
async function downloadAndRun(options: Parameters<typeof runTests>[0]) {
  const { runTests: run } = await import("@vscode/test-electron");
  return run(options);
}

async function downloadAndCommand(...parameters: Parameters<typeof runVSCodeCommand>) {
  const { runVSCodeCommand: run } = await import("@vscode/test-electron");
  return run(...parameters);
}

function dependenciesOf(root: string) {
  const { extensionDependencies = [] } = readManifest({
    folder: root,
    schema: dependenciesSchema
  });
  return extensionDependencies.filter(id => !id.startsWith(BUILT_IN_PREFIX));
}

function testsFile({ root, tests }: IntegrationTests) {
  const fallback = [DEFAULT_TESTS_FILE, DEFAULT_TYPESCRIPT_TESTS_FILE].find(file => existsSync(path.join(root, file)));
  const file = path.resolve(root, tests ?? fallback ?? DEFAULT_TESTS_FILE);
  if (!existsSync(file)) {
    throw new Error(`No tests at ${file}; add a module that exports run(), or name one with --tests`);
  }

  return file;
}

function workspacePath({ root, workspace }: IntegrationTests) {
  if (workspace === undefined) {
    return undefined;
  }

  const resolved = path.resolve(root, workspace);
  if (!existsSync(resolved)) {
    throw new Error(`No workspace at ${resolved}`);
  }

  return resolved;
}

/** Removes what the run made, whether or not it passed. */
function remove(folder: string) {
  rmSync(folder, {
    recursive: true,
    force: true,
    maxRetries: REMOVAL_RETRIES
  });
}

/** In a downloaded VS Code whose user data and extensions are temporary, so the user's own are never touched. */
async function runOnDesktop(options: IntegrationTests) {
  const { root, version, args = [], build } = options;
  const file = testsFile(options);
  const workspace = workspacePath(options);
  await build();
  // The download makes only the version's own folder, so a first run needs the ones above it
  mkdirSync(CACHE_FOLDER, { recursive: true });
  const profile = mkdtempSync(path.join(tmpdir(), "vscode-svelte-test-"));
  const download = {
    cachePath: CACHE_FOLDER,
    ...(version === undefined ? {} : { version })
  };
  const { args: folders, env } = isolatedVscode(profile);
  try {
    const dependencies = dependenciesOf(root);
    if (dependencies.length > 0) {
      const { runVSCodeCommand: command = downloadAndCommand } = options;
      await command([...dependencies.flatMap(id => ["--install-extension", id]), ...folders], {
        ...download,
        spawn: {
          env: {
            ...process.env,
            ...env
          }
        }
      });
    }

    const extensionTestsPath = TYPESCRIPT_FILE.test(file)
      ? await compileTests({
          root,
          file,
          host: HostTarget.NODE
        })
      : file;
    const { runTests: run = downloadAndRun } = options;
    return await run({
      ...download,
      extensionDevelopmentPath: root,
      extensionTestsPath,
      launchArgs: [
        // VS Code opens what comes first
        ...(workspace === undefined ? [] : [workspace]),
        ...folders,
        // It would disable the dependencies too; the temporary folder holds nothing else
        ...(dependencies.length > 0 ? [] : ["--disable-extensions"]),
        ...args
      ],
      extensionTestsEnv: {
        ...env,
        ELECTRON_RUN_AS_NODE: undefined
      }
    });
  } finally {
    remove(profile);
    remove(path.join(root, COMPILED_TESTS_FOLDER));
  }
}

/** In `@vscode/test-cli`, which reads the configurations and installs the dependencies itself. */
async function runConfigured(options: IntegrationTests) {
  const { root, version, workspace, args = [], build, runTool: run = runTool } = options;
  if (workspace !== undefined) {
    throw new Error("Name the workspace as `workspaceFolder` in .vscode-test, or run a --tests file");
  }

  const script = toolScript({
    root,
    tool: TestTool.CLI
  });
  await build();
  return run({
    root,
    script,
    args: [...(version === undefined ? [] : ["--code-version", version]), ...args]
  });
}

/** In a headless browser with `@vscode/test-web`. */
async function runOnWeb(options: IntegrationTests) {
  const { root, version, args = [], build, runTool: run = runTool } = options;
  const file = testsFile(options);
  const workspace = workspacePath(options);
  if (workspace?.endsWith(WORKSPACE_FILE_EXTENSION)) {
    throw new Error("A web extension host opens a workspace folder, not a .code-workspace file");
  }

  const script = toolScript({
    root,
    tool: TestTool.WEB
  });
  await build();
  try {
    const extensionTestsPath = await compileTests({
      root,
      file,
      host: HostTarget.WEB
    });
    return await run({
      root,
      script,
      args: [
        "--headless",
        `--extensionDevelopmentPath=${root}`,
        `--extensionTestsPath=${extensionTestsPath}`,
        ...(version === undefined ? [] : [`--quality=${version}`]),
        ...dependenciesOf(root).map(id => `--extensionId=${id}`),
        ...args,
        // The folder is the one argument without a name
        ...(workspace === undefined ? [] : [workspace])
      ]
    });
  } finally {
    remove(path.join(root, COMPILED_TESTS_FOLDER));
  }
}

/**
 * Builds the extension and runs its tests, and answers the exit code. A `.vscode-test.*` configuration runs unless
 * `tests` names a file or the host is the web.
 *
 * @throws {Error} For a missing tests entry, workspace or test runner, and when the tests fail.
 */
export async function runIntegrationTests(options: IntegrationTests) {
  const { root, tests, isWeb = false } = options;
  if (isWeb) {
    return runOnWeb(options);
  }

  const isConfigured = tests === undefined && CONFIG_FILES.some(file => existsSync(path.join(root, file)));
  return isConfigured ? runConfigured(options) : runOnDesktop(options);
}
