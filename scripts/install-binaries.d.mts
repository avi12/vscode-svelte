/** The environment variable that replaces the release's download address with another base URL. */
export const MIRROR_ENV: "VSCODE_SVELTE_BINARY_MIRROR";
/** The environment variable that sets the default target. */
export const TARGET_ENV: "VSCODE_SVELTE_TARGET";
/** The environment variable that names a folder of already fetched assets. */
export const DIRECTORY_ENV: "VSCODE_SVELTE_BINARIES_DIR";
/** What the release writes into the package. */
export const MANIFEST_FILE: "binaries.json";

/** One release asset of a target. */
export interface BinaryAsset {
  file: string;
  sha256: string;
  size: number;
}

/** The release manifest. */
export interface BinaryManifest {
  version: string;
  assets: Record<string, BinaryAsset>;
}

/** The result of an installation. */
export interface InstallResult {
  status: "installed" | "present" | "skipped" | "failed";
  folder?: string;
  message: string;
}

/** The targets a `fetch` names, or why one is unknown. */
export function parseTargets(options: { argv: string[]; env: NodeJS.ProcessEnv }): {
  targets?: string[];
  problem?: string;
};
/** The target of a machine, or why none fits. */
export function selectTarget(machine: { platform: string; arch: string; isMusl?: boolean }): {
  target?: string;
  problem?: string;
};
/** The folders that may hold a target's binaries, in order. */
export function binaryFolders(options: { root?: string; target: string; version: string; home?: string }): string[];
/** The release manifest of a package, or `undefined` for a checkout. */
export function readManifest(root?: string): BinaryManifest | undefined;
/** Makes sure this machine's binaries are in the package's `bin/<target>/`. */
export function installBinaries(options?: {
  root?: string;
  env?: NodeJS.ProcessEnv;
  platform?: string;
  arch?: string;
  isMusl?: boolean;
  home?: string;
  target?: string;
}): Promise<InstallResult>;
