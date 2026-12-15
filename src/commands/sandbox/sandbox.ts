// `vscode-svelte dev --sandbox`: a VS Code of its own for the dev loop, with its user data and extensions under the
// extension's `.vscode-svelte/sandbox/`, so the user's real profile and windows are never touched
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

import type { downloadAndUnzipVSCode } from "@vscode/test-electron";

import { isolatedVscode } from "#shared/isolated-vscode.ts";

/** Where downloaded VS Code builds are kept: outside the extension folder, so no package ships them. */
const CACHE_FOLDER = path.join(homedir(), ".cache", "vscode-svelte", "vscode-test");
const SANDBOX_FOLDER = path.join(".vscode-svelte", "sandbox");

/** The part of a started process the sandbox uses. */
interface Started {
  pid?: number | undefined;
  unref(): void;
  kill(): unknown;
}

/** Starts a process. */
type Start = (program: string, args: string[], options: { env: NodeJS.ProcessEnv; stdio: "ignore" }) => Started;

/** What {@link startSandbox} starts. */
interface SandboxOptions {
  /** The extension folder. */
  root: string;
  /** The VS Code version to download; the latest stable one when absent. */
  version?: string | undefined;
  /** Downloads a build, or finds the one downloaded, and names its executable. */
  download?: typeof downloadAndUnzipVSCode;
  start?: Start;
}

/** The folders of the sandbox of `root`. */
export function sandboxProfile(root: string) {
  return path.join(root, SANDBOX_FOLDER);
}

/**
 * Starts a VS Code that keeps to the sandbox of `root`, open on `root`; its extensions folder is what the dev loop
 * installs into, and `stop` closes that window, by its process id and nothing else.
 *
 * @example
 *   const { extensionsDir, stop } = await startSandbox({ root });
 */
export async function startSandbox({ root, version, download, start = spawn }: SandboxOptions) {
  const profile = sandboxProfile(root);
  const { userData, extensions, args, env } = isolatedVscode(profile);
  for (const folder of [userData, extensions]) {
    mkdirSync(folder, { recursive: true });
  }

  const downloader = download ?? (await import("@vscode/test-electron")).downloadAndUnzipVSCode;
  mkdirSync(CACHE_FOLDER, { recursive: true });
  const executable = await downloader({
    cachePath: CACHE_FOLDER,
    ...(version === undefined ? {} : { version })
  });
  const child = start(executable, [...args, "--new-window", root], {
    env: {
      ...process.env,
      ...env,
      ELECTRON_RUN_AS_NODE: undefined
    },
    stdio: "ignore"
  });
  child.unref();
  return {
    extensionsDir: extensions,
    pid: child.pid,
    stop() {
      child.kill();
    }
  };
}
