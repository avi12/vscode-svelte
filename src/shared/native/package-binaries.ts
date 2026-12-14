import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { binaryFolders, MANIFEST_FILE, readManifest, TARGET_ENV } from "#install-binaries";

/** This package's folder, which holds `bin/<platform>-<arch>/` once the binaries are fetched. */
export const PACKAGE_ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const INSTALL_SCRIPT = path.join("scripts", "install-binaries.mjs");
const triedRoots = new Set<string>();

/** The folder of this machine's prebuilt binaries: the one that holds them, else where they would be fetched to. */
export function packagedFolder({
  root = PACKAGE_ROOT,
  home
}: {
  root?: string;
  home?: string;
} = {}) {
  const manifest = readManifest(root);
  const folders = binaryFolders({
    root,
    target: process.env[TARGET_ENV] || `${process.platform}-${process.arch}`,
    version: manifest?.version ?? "0.0.0",
    ...(home && {
      home
    })
  });
  return folders.find(folder => existsSync(folder)) ?? folders[0] ?? "";
}

/** Whether the package is a release, which names its binaries in `binaries.json`, rather than a clone. */
export function isRelease({ root = PACKAGE_ROOT }: { root?: string } = {}) {
  return existsSync(path.join(root, MANIFEST_FILE));
}

/** Runs the install script in `root` with `args` (`--target` ones), which prints what it does; whether it succeeded. */
export function runInstaller({
  root = PACKAGE_ROOT,
  args = []
}: {
  root?: string;
  args?: string[];
} = {}) {
  const { status } = spawnSync(process.execPath, [path.join(root, INSTALL_SCRIPT), ...args], {
    cwd: root,
    stdio: "inherit"
  });
  return status === 0;
}

/**
 * Fetches the release's binaries once per process, the first time one is needed: there is no install-time hook. Nothing
 * for a clone.
 *
 * @returns Whether the binaries are in `packagedFolder` now.
 */
export function fetchPackagedBinaries({
  root = PACKAGE_ROOT,
  install = runInstaller
}: {
  root?: string;
  install?: (run: { root: string }) => boolean;
} = {}) {
  if (!isRelease({ root })) {
    return false;
  }

  if (!triedRoots.has(root)) {
    triedRoots.add(root);
    console.log(`vscode-svelte: fetching the ${process.platform}-${process.arch} binaries (once)`);
    install({ root });
  }

  return existsSync(packagedFolder({ root }));
}
