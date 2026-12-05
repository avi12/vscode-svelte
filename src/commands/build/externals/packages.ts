// Finds installed packages as Node does, through the links of Bun's and pnpm's layouts
import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";

import * as z from "zod";

import { MANIFEST_FILE } from "#shared/manifest/manifest.ts";

export const MODULES_FOLDER = "node_modules";

const dependenciesSchema = z.record(z.string(), z.string()).default({});
const packageSchema = z.looseObject({
  name: z.string().optional(),
  dependencies: dependenciesSchema,
  optionalDependencies: dependenciesSchema,
  peerDependencies: dependenciesSchema,
  os: z.array(z.string()).optional(),
  cpu: z.array(z.string()).optional()
});

/** The manifest of the package in `folder`. */
export function readPackage(folder: string) {
  return packageSchema.parse(JSON.parse(readFileSync(path.join(folder, MANIFEST_FILE), "utf8")));
}

/**
 * `folder` and every folder above it.
 *
 * @yields {string} Each folder, the nearest first.
 */
function* upwardsFrom(folder: string) {
  let current = folder;
  while (current !== path.dirname(current)) {
    yield current;
    current = path.dirname(current);
  }
}

/** The real folder of the dependency `name` as the package in `from` resolves it, or `undefined` when not installed. */
export function findDependency({ name, from }: { name: string; from: string }) {
  for (const folder of upwardsFrom(from)) {
    const candidate = path.join(folder, MODULES_FOLDER, name);
    if (existsSync(path.join(candidate, MANIFEST_FILE))) {
      return realpathSync.native(candidate);
    }
  }
  return undefined;
}

/** The package name a bare specifier starts with. */
export function packageNameOf(specifier: string) {
  const [first = "", second = ""] = specifier.split("/");
  return first.startsWith("@") ? `${first}/${second}` : first;
}

/**
 * The folder of the package `name` that holds `file`: the one under `node_modules`, or for a linked package the one
 * above it whose manifest says that name. `undefined` for a file of no such package, such as one behind an alias.
 */
export function packageFolderOf({ file, name }: { file: string; name: string }) {
  const segments = path.normalize(file).split(path.sep);
  const modules = segments.lastIndexOf(MODULES_FOLDER);
  if (modules >= 0) {
    const isScoped = segments[modules + 1]?.startsWith("@") === true;
    const end = modules + (isScoped ? "@scope/name" : "name").split("/").length + 1;
    return segments.slice(0, end).join(path.sep);
  }

  return upwardsFrom(path.dirname(file)).find(
    folder => existsSync(path.join(folder, MANIFEST_FILE)) && readPackage(folder).name === name
  );
}
