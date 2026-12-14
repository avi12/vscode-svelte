import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { NATIVE_BINARY_ENV } from "#shared/protocol.ts";

import { fetchPackagedBinaries, isRelease, PACKAGE_ROOT, packagedFolder } from "./package-binaries.ts";
import { executableName } from "./platforms.ts";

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
interface BinarySource {
  name?: (typeof Binary)[keyof typeof Binary];
  env?: NodeJS.ProcessEnv;
  workspace?: string;
  /** The package folder, whose `bin/<platform>-<arch>/` holds the binaries a release installs. */
  root?: string;
  /** Fetches the release's binaries into the package; the install script when left out. */
  install?: (run: { root: string }) => boolean;
  /** Runs `cargo` in the workspace. */
  cargo?: (run: { args: string[]; cwd: string }) => {
    status: number | null;
    error?: Error | undefined;
  };
}

/** The binary in this package's `bin/<platform>-<arch>/`, where its install script put it; `undefined` when it is not. */
function packagedBinary({ name, root }: { name: string; root: string }) {
  const binary = path.join(
    packagedFolder({ root }),
    executableName({
      name,
      platform: process.platform
    })
  );
  return existsSync(binary) ? binary : undefined;
}

function runCargo({ args, cwd }: { args: string[]; cwd: string }) {
  return spawnSync("cargo", args, {
    cwd,
    stdio: "inherit"
  });
}

/**
 * Where a binary is, built or not: what its variable names, else the one in this package's `bin/`, else the release
 * build in this package.
 */
export function serverBinaryPath({
  name = Binary.HOST,
  env = process.env,
  workspace = NATIVE_WORKSPACE,
  root = PACKAGE_ROOT
}: Omit<BinarySource, "cargo" | "install"> = {}) {
  const executable = executableName({
    name,
    platform: process.platform
  });
  return (
    env[BINARY_VARIABLES[name]] ??
    packagedBinary({
      name,
      root
    }) ??
    path.join(workspace, "target", "release", executable)
  );
}

/** Builds `names` into the workspace's own target folder. */
function buildInWorkspace({
  names,
  workspace,
  cargo
}: {
  names: (typeof Binary)[keyof typeof Binary][];
  workspace: string;
  cargo: NonNullable<BinarySource["cargo"]>;
}) {
  const packages = names.flatMap(name => ["--package", name]);
  const variables = names.map(name => BINARY_VARIABLES[name]).join(", ");
  const { status, error } = cargo({
    // The target folder is named, so a CARGO_TARGET_DIR of the environment does not move the binary elsewhere
    args: ["build", "--release", "--locked", ...packages, "--target-dir", path.join(workspace, "target")],
    cwd: workspace
  });
  if (error !== undefined) {
    const fix = `install Rust from https://rustup.rs, or set ${variables}`;
    throw new Error(`Cannot build ${names.join(", ")}: cargo did not start (${error.message}); ${fix}`);
  }

  if (status !== 0) {
    const need = "it needs intellij-svelte checked out beside this repository";
    throw new Error(`Cannot build ${names.join(", ")}: \`cargo build --release\` failed in ${workspace}; ${need}`);
  }
}

/**
 * Builds the binaries `ensureServerBinary` takes from this package's own workspace, a linked checkout's, so none is
 * older than its sources; `cargo` does nothing for a current one. Those a variable or the package's `bin/` names are
 * left as they are.
 *
 * @throws {Error} When the build fails, rather than running a stale binary.
 */
export function refreshServerBinaries({
  env = process.env,
  workspace = NATIVE_WORKSPACE,
  root = PACKAGE_ROOT,
  cargo = runCargo
}: Omit<BinarySource, "name" | "install"> = {}) {
  if (!existsSync(path.join(workspace, "Cargo.toml"))) {
    return;
  }

  const names = Object.values(Binary).filter(
    name =>
      env[BINARY_VARIABLES[name]] === undefined &&
      packagedBinary({
        name,
        root
      }) === undefined
  );
  if (names.length > 0) {
    buildInWorkspace({
      names,
      workspace,
      cargo
    });
  }
}

/**
 * A dev server's binary, `vscode-hot` unless `name` says: the one its variable names, else the one in this package's
 * `bin/<platform>-<arch>/` (a release's install script fetches it, and so does this the first time it is needed), else the release build in this package, which `cargo` builds first when it is missing and the Cargo
 * workspace is there.
 *
 * @returns Its absolute path.
 * @throws {Error} When it is missing and cannot be built, saying what to install or run.
 */
export function ensureServerBinary({
  name = Binary.HOST,
  env = process.env,
  workspace = NATIVE_WORKSPACE,
  root = PACKAGE_ROOT,
  install,
  cargo = runCargo
}: BinarySource = {}) {
  const variable = BINARY_VARIABLES[name];
  const named = env[variable];
  const binary = serverBinaryPath({
    name,
    env,
    workspace,
    root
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

  const isFetched = fetchPackagedBinaries({
    root,
    ...(install && {
      install
    })
  });
  const fetched = packagedBinary({
    name,
    root
  });
  if (isFetched && fetched !== undefined) {
    return fetched;
  }

  if (!existsSync(path.join(workspace, "Cargo.toml"))) {
    const advice = isRelease({ root })
      ? `run \`node ${path.join(root, "scripts", "install-binaries.mjs")}\` to see why they were not fetched (set VSCODE_SVELTE_BINARY_MIRROR or VSCODE_SVELTE_BINARIES_DIR behind a firewall)`
      : "build it";
    throw new Error(`No ${name} binary for ${process.platform}-${process.arch}: ${advice}, or set ${variable}`);
  }

  console.log(`Building ${name}, a dev server, in ${workspace} (once)`);
  buildInWorkspace({
    names: [name],
    workspace,
    cargo
  });

  if (!existsSync(binary)) {
    throw new Error(`Cannot build ${name}: cargo made no ${binary}`);
  }

  return binary;
}
