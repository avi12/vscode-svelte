// Tells the dependencies that cannot be part of a bundle: those that load or read files of their own
import { readdir } from "node:fs/promises";
import path from "node:path";

import { findDependency, MODULES_FOLDER, readPackage } from "./packages.ts";

/** The file Node-API addons are built from. */
const GYP_FILE = "binding.gyp";
/** Where `prebuildify` puts addons. */
const PREBUILDS_FOLDER = "prebuilds";

/** Native addons and WebAssembly modules. */
export const BinaryExtension = {
  ADDON: ".node",
  WASM: ".wasm"
} as const;

const binaryExtensions: ReadonlySet<string> = new Set(Object.values(BinaryExtension));

/** Whether the package in `folder` holds a native addon, its sources or a `.wasm`, its dependencies aside. */
async function hasBinaryFiles(folder: string) {
  const entries = await readdir(folder, {
    recursive: true,
    withFileTypes: true
  });
  return entries.some(entry => {
    const segments = path.relative(folder, path.join(entry.parentPath, entry.name)).split(path.sep);
    if (segments.includes(MODULES_FOLDER)) {
      return false;
    }

    return entry.isDirectory()
      ? entry.name === PREBUILDS_FOLDER
      : entry.name === GYP_FILE || binaryExtensions.has(path.extname(entry.name));
  });
}

/** Whether an installed optional dependency is for one platform, as the packages of prebuilt binaries are. */
function hasPlatformDependency(folder: string) {
  return Object.keys(readPackage(folder).optionalDependencies).some(name => {
    const found = findDependency({
      name,
      from: folder
    });
    if (found === undefined) {
      return false;
    }

    const { os, cpu } = readPackage(found);
    return os !== undefined || cpu !== undefined;
  });
}

/** Whether the package in `folder` has to ship as files, rather than inside a bundle. */
export async function needsItsFiles(folder: string) {
  return hasPlatformDependency(folder) || (await hasBinaryFiles(folder));
}
