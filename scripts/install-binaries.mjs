import { spawnSync } from "node:child_process";
// Fetches the prebuilt binaries of this machine's platform into `<package>/bin/<target>/` (else `~/.vscode-svelte/bin/
// <version>/<target>/` when the package is read-only, or too deep for Windows): run lazily by the runtime the first time
// a binary is needed, and by `vscode-svelte fetch`. There is no install-time hook. Plain Node, no dependencies, since it
// runs before anything else is installed. `binaries.json`, which the release writes into the package, names the release
// asset of each target and its sha256; a clone of the repository has none, builds with Cargo and needs nothing here
import { createHash } from "node:crypto";
import { accessSync, constants } from "node:fs";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from "node:fs";
import http from "node:http";
import https from "node:https";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import distribution from "#shared/native/platforms.json" with { type: "json" };

/** The environment variable that replaces the release's download address with another base URL, for a mirror. */
export const MIRROR_ENV = "VSCODE_SVELTE_BINARY_MIRROR";
/** The environment variable that sets the default target, which wins over detection and loses to `--target`. */
export const TARGET_ENV = "VSCODE_SVELTE_TARGET";
/** The environment variable that names a folder of already fetched assets, for an install without a network. */
export const DIRECTORY_ENV = "VSCODE_SVELTE_BINARIES_DIR";
/** What the release writes into the package: the version and the asset of each target. */
export const MANIFEST_FILE = "binaries.json";
/** The folder of the package that holds one subfolder of binaries per target. */
const BINARY_FOLDER = "bin";
const MARKER_FILE = ".installed.json";
const RELEASE_BASE = "https://github.com/avi12/vscode-svelte/releases/download";
const EXECUTABLE_MODE = 0o755;
const MAX_REDIRECTS = 5;
const HTTP_OK = 200;
const HTTP_REDIRECT = 300;
const HTTP_BAD_REQUEST = 400;
/** The longest path that Windows starts a program from, or in, whatever its long path setting. */
const WINDOWS_LONGEST_PATH = 259;
/** What the name of a binary, or the process id of a folder it is unpacked in, may add to a target's folder. */
const NAME_ROOM = 32;
const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SUPPORTED = new Set(distribution.platforms.map(({ platform, arch }) => `${platform}-${arch}`));

/**
 * The target of a machine, `<platform>-<arch>`, or why none fits: only glibc Linux is built, so a musl one is refused.
 *
 * @example
 * selectTarget({ platform: "linux", arch: "x64", isMusl: false }); // { target: "linux-x64" }
 */
export function selectTarget({ platform, arch, isMusl = false }) {
  const target = `${platform}-${arch}`;
  if (isMusl) {
    return {
      problem: `${target} with musl libc has no prebuilt binaries; use a glibc system or build them with Cargo`
    };
  }

  return SUPPORTED.has(target) ? { target } : { problem: `${target} has no prebuilt binaries` };
}

/**
 * The targets a `fetch` names: each `--target` value (a comma list too, or `all`), else `VSCODE_SVELTE_TARGET`, else
 * none, which means this machine's. An unknown one is a `problem` naming the valid ones.
 *
 * @example
 * parseTargets({ argv: ["--target", "linux-x64,darwin-arm64"], env: {} }); // { targets: ["linux-x64", "darwin-arm64"] }
 */
export function parseTargets({ argv, env }) {
  const named = argv.flatMap((word, index) => (word === "--target" ? [argv[index + 1] ?? ""] : []));
  const words = (named.length > 0 ? named : [env[TARGET_ENV] ?? ""]).flatMap(value => value.split(",")).filter(Boolean);
  const targets = words.flatMap(word => (word === "all" ? [...SUPPORTED] : [word]));
  const unknown = targets.find(target => !SUPPORTED.has(target));
  if (unknown !== undefined) {
    return { problem: `unknown target ${unknown}; the targets are ${[...SUPPORTED].join(", ")}, or all` };
  }

  return { targets: [...new Set(targets)] };
}

/** Whether this process runs on musl libc, which Node's report names by the absence of a glibc version. */
function runsOnMusl() {
  if (process.platform !== "linux") {
    return false;
  }

  const { header } = process.report.getReport();
  return header.glibcVersionRuntime === undefined;
}

/** The folder one target's binaries are in, which may not exist yet. */
function targetFolder({ root = PACKAGE_ROOT, target }) {
  return path.join(root, BINARY_FOLDER, target);
}

/** The folders that may hold a target's binaries, in order: the package's, then the user's cache. */
export function binaryFolders({ root = PACKAGE_ROOT, target, version, home = homedir() }) {
  return [
    targetFolder({
      root,
      target
    }),
    path.join(home, ".vscode-svelte", BINARY_FOLDER, version, target)
  ];
}

/** Whether a binary in `folder` can be started, which Windows refuses for a deep one, such as of a nested install. */
function isStartable({ folder, platform }) {
  return platform !== "win32" || folder.length + NAME_ROOM <= WINDOWS_LONGEST_PATH;
}

function isWritable(folder) {
  try {
    mkdirSync(folder, { recursive: true });
    accessSync(folder, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/** The release manifest of a package, or `undefined` for a clone of the repository, which has none. */
export function readManifest(root = PACKAGE_ROOT) {
  const file = path.join(root, MANIFEST_FILE);
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined;
}

function sha256Of(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function isInstalled({ folder, asset }) {
  const marker = path.join(folder, MARKER_FILE);
  if (!existsSync(marker)) {
    return false;
  }

  try {
    return JSON.parse(readFileSync(marker, "utf8")).sha256 === asset.sha256;
  } catch {
    return false;
  }
}

/** Reads over http(s), following the redirects a release download makes. */
function download({ address, redirects = MAX_REDIRECTS }) {
  return new Promise((resolve, reject) => {
    const get = address.startsWith("http:") ? http.get : https.get;
    get(address, response => {
      const { statusCode = 0, headers } = response;
      const isRedirect = statusCode >= HTTP_REDIRECT && statusCode < HTTP_BAD_REQUEST && headers.location !== undefined;
      const canFollow = isRedirect && redirects > 0;
      if (canFollow) {
        response.resume();
        resolve(
          download({
            address: new URL(headers.location, address).href,
            redirects: redirects - 1
          })
        );
        return;
      }

      if (statusCode !== HTTP_OK) {
        response.resume();
        reject(new Error(`${address} answered ${statusCode}`));
        return;
      }

      const chunks = [];
      response.on("data", chunk => chunks.push(chunk));
      response.on("end", () => resolve(Buffer.concat(chunks)));
      response.on("error", reject);
    }).on("error", reject);
  });
}

async function fetchAsset({ asset, version, env }) {
  const directory = env[DIRECTORY_ENV];
  if (directory) {
    return readFileSync(path.join(directory, asset.file));
  }

  // Node 24 routes requests through HTTPS_PROXY when asked to
  if (env.HTTPS_PROXY || env.https_proxy) {
    http.setGlobalProxyFromEnv?.();
  }

  const mirror = env[MIRROR_ENV];
  const base = mirror ? mirror.replace(/\/+$/u, "") : `${RELEASE_BASE}/v${version}`;
  return download({ address: `${base}/${asset.file}` });
}

/** Unpacks a `.tgz` into `folder` with the system's `tar`, which Windows 10, macOS and Linux all ship. */
function extract({ bytes, folder }) {
  mkdirSync(folder, { recursive: true });
  const archive = "asset.tgz";
  writeFileSync(path.join(folder, archive), bytes);
  // Run in the folder with a relative name: a drive letter in an argument confuses GNU tar on Windows
  const { status, error } = spawnSync("tar", ["-xzf", archive], {
    cwd: folder,
    stdio: "ignore"
  });
  rmSync(path.join(folder, archive), { force: true });

  if (error !== undefined || status !== 0) {
    throw new Error(`tar could not unpack the download${error ? ` (${error.message})` : ""}`);
  }
}

/**
 * Makes sure this machine's binaries are in `<root>/bin/<target>/`: nothing when a clone has no manifest or they are
 * already there, else it downloads the asset (or reads it from `VSCODE_SVELTE_BINARIES_DIR`), checks its sha256, unpacks
 * it beside the target and renames it into place.
 *
 * @example
 * const { status, message } = await installBinaries({ root, env: process.env });
 * @returns `status` is `installed`, `present`, `skipped` (nothing to fetch for this checkout) or `failed`, with a
 * one-line `message`, and `folder` where the binaries are.
 */
export async function installBinaries({
  root = PACKAGE_ROOT,
  env = process.env,
  platform = process.platform,
  arch = process.arch,
  isMusl = runsOnMusl(),
  home = homedir(),
  target: wanted = parseTargets({
    argv: [],
    env
  }).targets?.[0]
} = {}) {
  const manifest = readManifest(root);
  if (manifest === undefined) {
    return {
      status: "skipped",
      message: "no binaries.json: a checkout builds its binaries with Cargo"
    };
  }

  const isNamed = wanted !== undefined;
  const { target, problem } = isNamed
    ? { target: wanted }
    : selectTarget({
        platform,
        arch,
        isMusl
      });
  if (problem !== undefined) {
    return {
      status: "failed",
      message: problem
    };
  }

  const asset = manifest.assets[target];
  if (asset === undefined) {
    return {
      status: "failed",
      message: `this release has no binaries for ${target}`
    };
  }

  const candidates = binaryFolders({
    root,
    target,
    version: manifest.version,
    home
  });
  const installedFolder = candidates.find(candidate =>
    isInstalled({
      folder: candidate,
      asset
    })
  );
  const writableFolder = candidates.find(candidate => {
    const isTakingPrograms = isStartable({
      folder: candidate,
      platform
    });
    return isTakingPrograms && isWritable(path.dirname(candidate));
  });
  const folder = installedFolder ?? writableFolder ?? candidates[0];
  if (
    isInstalled({
      folder,
      asset
    })
  ) {
    return {
      status: "present",
      folder,
      message: `the ${target} binaries are installed`
    };
  }

  const staging = path.join(path.dirname(folder), `.${target}-${process.pid}`);
  try {
    const bytes = await fetchAsset({
      asset,
      version: manifest.version,
      env
    });
    const actual = sha256Of(bytes);
    if (actual !== asset.sha256) {
      throw new Error(`${asset.file} has sha256 ${actual}, not the ${asset.sha256} the release lists`);
    }

    rmSync(staging, {
      recursive: true,
      force: true
    });
    extract({
      bytes,
      folder: staging
    });
    for (const file of readdirSync(staging)) {
      chmodSync(path.join(staging, file), EXECUTABLE_MODE);
    }

    writeFileSync(
      path.join(staging, MARKER_FILE),
      JSON.stringify({
        version: manifest.version,
        sha256: asset.sha256
      })
    );
    rmSync(folder, {
      recursive: true,
      force: true
    });
    renameSync(staging, folder);
    return {
      status: "installed",
      folder,
      message: `installed the ${target} binaries`
    };
  } catch (error) {
    rmSync(staging, {
      recursive: true,
      force: true
    });
    return {
      status: "failed",
      message: `could not install the ${target} binaries: ${error.message}`
    };
  }
}

const IS_MAIN = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (IS_MAIN) {
  const { targets = [], problem } = parseTargets({
    argv: process.argv.slice(2),
    env: process.env
  });
  if (problem !== undefined) {
    console.error(`vscode-svelte: ${problem}`);
    process.exitCode = 1;
  }

  const isValid = problem === undefined;
  const toFetch = targets.length > 0 ? targets : [undefined];
  for (const target of isValid ? toFetch : []) {
    const { status, message } = await installBinaries({ target });
    if (status === "failed") {
      console.error(
        `vscode-svelte: ${message}; set ${DIRECTORY_ENV} to a folder of the release's files, or ${MIRROR_ENV} to another base URL`
      );
      process.exitCode = 1;
    } else if (status === "installed") {
      console.log(`vscode-svelte: ${message}`);
    }
  }
}
