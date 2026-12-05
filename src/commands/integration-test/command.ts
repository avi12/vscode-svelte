// `vscode-svelte test`: builds the extension and runs its integration tests in a VS Code of their own
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";

import type { runTests } from "@vscode/test-electron";

/** The tests' entry when `--tests` names none: a module that exports `run()`. */
export const DEFAULT_TESTS_FILE = "test/index.cjs";
/** Where downloaded VS Code builds are kept: outside the extension folder, so no package ships them. */
const CACHE_FOLDER = path.join(homedir(), ".cache", "vscode-svelte", "vscode-test");
/** VS Code may hold a file of its profile for a moment after it ends. */
const REMOVAL_RETRIES = 3;

/** What runs a VS Code test instance: `runTests` of `@vscode/test-electron`. */
type RunTests = typeof runTests;

/** What {@link runIntegrationTests} runs. */
interface IntegrationTests {
  /** The extension folder. */
  root: string;
  /** The tests' entry, relative to the extension folder or absolute. */
  tests: string;
  /** The VS Code version to download; the latest stable one when absent. */
  version?: string | undefined;
  /** Builds the extension, which the tests run against. */
  build: () => Promise<unknown>;
  runTests?: RunTests;
}

/** Loaded on demand, so the other commands never pay for it. */
async function downloadAndRun(options: Parameters<RunTests>[0]) {
  const { runTests: run } = await import("@vscode/test-electron");
  return run(options);
}

/**
 * Builds the extension and runs its tests in a downloaded VS Code, whose user data and extensions live in a temporary
 * folder, so nothing of the user's own VS Code is read or written. Answers the exit code.
 *
 * @throws {Error} For a missing tests entry, and when the tests fail.
 */
export async function runIntegrationTests({
  root,
  tests,
  version,
  build,
  runTests: run = downloadAndRun
}: IntegrationTests) {
  const extensionTestsPath = path.resolve(root, tests);
  if (!existsSync(extensionTestsPath)) {
    throw new Error(`No tests at ${extensionTestsPath}; add a module that exports run(), or name one with --tests`);
  }

  await build();
  // The download makes only the version's own folder, so a first run needs the ones above it
  mkdirSync(CACHE_FOLDER, { recursive: true });
  const profile = mkdtempSync(path.join(tmpdir(), "vscode-svelte-test-"));
  try {
    return await run({
      extensionDevelopmentPath: root,
      extensionTestsPath,
      cachePath: CACHE_FOLDER,
      launchArgs: [
        `--user-data-dir=${path.join(profile, "user-data")}`,
        `--extensions-dir=${path.join(profile, "extensions")}`,
        "--disable-extensions"
      ],
      // A terminal of VS Code sets it, which would start the test instance as plain Node
      extensionTestsEnv: {
        ELECTRON_RUN_AS_NODE: undefined
      },
      ...(version === undefined ? {} : { version })
    });
  } finally {
    rmSync(profile, {
      recursive: true,
      force: true,
      maxRetries: REMOVAL_RETRIES
    });
  }
}
