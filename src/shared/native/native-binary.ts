import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { NATIVE_BINARY_ENV } from "#shared/protocol.ts";

/** The Cargo workspace of the dev server. */
const NATIVE_WORKSPACE = fileURLToPath(new URL("../../../tooling", import.meta.url));

/**
 * The dev servers: of the host modules and of the webview pages, the dev loop that keeps them running, and the relay
 * that owns the host modules' web requests.
 */
export const Binary = {
  HOST: "vscode-hot",
  PAGES: "vscode-web",
  DEV: "vscode-dev",
  RELAY: "vscode-relay"
} as const;

/** The environment variable that names each when it is built elsewhere. */
const BINARY_VARIABLES = {
  [Binary.HOST]: NATIVE_BINARY_ENV,
  [Binary.PAGES]: "VSCODE_SVELTE_WEB_HOT",
  [Binary.DEV]: "VSCODE_SVELTE_DEV",
  [Binary.RELAY]: "VSCODE_SVELTE_RELAY"
} as const;

/** Where the binary comes from, which tests replace. */
export interface BinarySource {
  name?: (typeof Binary)[keyof typeof Binary];
  env?: NodeJS.ProcessEnv;
  workspace?: string;
  /** Runs `cargo` in the workspace. */
  cargo?: (run: { args: string[]; cwd: string }) => {
    status: number | null;
    error?: Error | undefined;
  };
}

function runCargo({ args, cwd }: { args: string[]; cwd: string }) {
  return spawnSync("cargo", args, {
    cwd,
    stdio: "inherit"
  });
}

/** Where a binary is, built or not: what its variable names, else the release build in this package. */
export function serverBinaryPath({
  name = Binary.HOST,
  env = process.env,
  workspace = NATIVE_WORKSPACE
}: Omit<BinarySource, "cargo"> = {}) {
  const executable = process.platform === "win32" ? `${name}.exe` : name;
  return env[BINARY_VARIABLES[name]] ?? path.join(workspace, "target", "release", executable);
}

/**
 * A dev server's binary, `vscode-hot` unless `name` says: the one its variable names, else the release build in this
 * package, which `cargo` builds first when it is missing.
 *
 * @returns Its absolute path.
 * @throws {Error} When it is missing and cannot be built, saying what to install or run.
 */
export function ensureServerBinary({
  name = Binary.HOST,
  env = process.env,
  workspace = NATIVE_WORKSPACE,
  cargo = runCargo
}: BinarySource = {}) {
  const variable = BINARY_VARIABLES[name];
  const named = env[variable];
  const binary = serverBinaryPath({
    name,
    env,
    workspace
  });
  if (named !== undefined) {
    if (!existsSync(named)) {
      throw new Error(`No ${name} binary at ${named}, which ${variable} names: build it, or unset it`);
    }

    return named;
  }

  if (existsSync(binary)) {
    return binary;
  }

  console.log(`Building ${name}, a dev server, in ${workspace} (once)`);
  const { status, error } = cargo({
    // The target folder is named, so a CARGO_TARGET_DIR of the environment does not move the binary elsewhere
    args: ["build", "--release", "--locked", "--package", name, "--target-dir", path.join(workspace, "target")],
    cwd: workspace
  });
  if (error !== undefined) {
    const fix = `install Rust from https://rustup.rs, or set ${variable}`;
    throw new Error(`Cannot build ${name}: cargo did not start (${error.message}); ${fix}`);
  }

  const isBuilt = status === 0 && existsSync(binary);
  if (!isBuilt) {
    const need = "it needs intellij-svelte checked out beside this repository";
    throw new Error(`Cannot build ${name}: \`cargo build --release\` failed in ${workspace}; ${need}`);
  }

  return binary;
}
