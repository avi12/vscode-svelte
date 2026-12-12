// `vscode-svelte test`: builds the extension and runs its integration tests, in a VS Code of their own, in the runner
// `.vscode-test.*` configures, or in a web extension host
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";

import type { runTests, runVSCodeCommand } from "@vscode/test-electron";

import { HostTarget } from "#runtime/entrypoints/discover.ts";
import { isolatedVscode } from "#shared/isolated-vscode.ts";

import { compileTests } from "./compile.ts";
import { planTests } from "./plan.ts";
import type { TestPlan } from "./plan.ts";
import { runTool } from "./tools.ts";

/** Where downloaded VS Code builds are kept: outside the extension folder, so no package ships them. */
const CACHE_FOLDER = path.join(homedir(), ".cache", "vscode-svelte", "vscode-test");
/** VS Code may hold a file of its profile for a moment after it ends. */
const REMOVAL_RETRIES = 3;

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

/** Removes what the run made, whether or not it passed. */
function remove(folder: string) {
  rmSync(folder, {
    recursive: true,
    force: true,
    maxRetries: REMOVAL_RETRIES
  });
}

/** In a downloaded VS Code whose user data and extensions are temporary, so the user's own are never touched. */
async function runOnDesktop({
  options,
  plan
}: {
  options: IntegrationTests;
  plan: Extract<TestPlan, { mode: "desktop" }>;
}) {
  const { root, version, build } = options;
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
    if (plan.hasDependencies) {
      const { runVSCodeCommand: command = downloadAndCommand } = options;
      await command([...plan.installArguments, ...folders], {
        ...download,
        spawn: {
          env: {
            ...process.env,
            ...env
          }
        }
      });
    }

    const extensionTestsPath = plan.isTypescript
      ? await compileTests({
          root,
          file: plan.testsFile,
          host: HostTarget.NODE,
          compiled: plan.compiled
        })
      : plan.testsFile;
    const { runTests: run = downloadAndRun } = options;
    return await run({
      ...download,
      extensionDevelopmentPath: root,
      extensionTestsPath,
      launchArgs: [...plan.launchBefore, ...folders, ...plan.launchAfter],
      extensionTestsEnv: {
        ...env,
        ELECTRON_RUN_AS_NODE: undefined
      }
    });
  } finally {
    remove(profile);
    remove(plan.compiled.folder);
  }
}

/** In `@vscode/test-cli`, which reads the configurations and installs the dependencies itself. */
async function runConfigured({
  options,
  plan
}: {
  options: IntegrationTests;
  plan: Extract<TestPlan, { mode: "configured" }>;
}) {
  const { root, build, runTool: run = runTool } = options;
  await build();
  return run({
    root,
    script: plan.script,
    args: plan.args
  });
}

/** In a headless browser with `@vscode/test-web`. */
async function runOnWeb({ options, plan }: { options: IntegrationTests; plan: Extract<TestPlan, { mode: "web" }> }) {
  const { root, build, runTool: run = runTool } = options;
  await build();
  try {
    await compileTests({
      root,
      file: plan.testsFile,
      host: HostTarget.WEB,
      compiled: plan.compiled
    });
    return await run({
      root,
      script: plan.script,
      args: plan.args
    });
  } finally {
    remove(plan.compiled.folder);
  }
}

/**
 * Builds the extension and runs its tests, and answers the exit code. `vscode-dev plan test` decides where they run:
 * a `.vscode-test.*` configuration runs unless `tests` names a file or the host is the web.
 *
 * @throws {Error} For a missing tests entry, workspace or test runner, and when the tests fail.
 */
export async function runIntegrationTests(options: IntegrationTests) {
  const { root, tests, version, workspace, args = [], isWeb = false } = options;
  const plan = planTests({
    root,
    tests,
    version,
    workspace,
    args,
    isWeb
  });
  switch (plan.mode) {
    case "web":
      return runOnWeb({
        options,
        plan
      });
    case "configured":
      return runConfigured({
        options,
        plan
      });
    case "desktop":
      return runOnDesktop({
        options,
        plan
      });
  }
}
