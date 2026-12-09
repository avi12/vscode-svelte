// What the specifiers of an installed package lead to, read from its manifest under one side's export conditions
import { readdirSync } from "node:fs";
import path from "node:path";

const ROOT_SUBPATH = ".";
const PATTERN = "*";

/** `[specifier past the package name, file from the package folder]`: `""` is the package itself. */
export type Target = readonly [subpath: string, file: string];

/** The file an `exports` value names under `conditions`: the first matching key wins, as Node reads it. */
function conditionalTarget({ value, conditions }: { value: unknown; conditions: ReadonlySet<string> }) {
  // Depth first, as the values are written
  const pending = [value];
  while (pending.length > 0) {
    const next = pending.shift();
    if (typeof next === "string") {
      return next;
    }

    if (typeof next !== "object" || next === null) {
      continue;
    }

    const inner = Array.isArray(next)
      ? next
      : Object.entries(next).flatMap(([condition, nested]) => (conditions.has(condition) ? [nested] : []));
    pending.unshift(...inner);
  }
  return null;
}

/** The `exports` as a map of subpaths, which a package of one entry may leave out. */
function subpathsOf(exported: unknown) {
  const isMap =
    typeof exported === "object" &&
    exported !== null &&
    !Array.isArray(exported) &&
    Object.keys(exported).every(key => key.startsWith(ROOT_SUBPATH));
  return isMap ? Object.entries(exported) : [[ROOT_SUBPATH, exported] as const];
}

/** Each file of the package a subpath pattern such as `./icons/*` stands for. */
function expandPattern({ folder, subpath, file }: { folder: string; subpath: string; file: string }) {
  const [before = "", after = ""] = path.posix.normalize(file).split(PATTERN);
  return readdirSync(folder, {
    recursive: true,
    withFileTypes: true
  }).flatMap(entry => {
    const found = path.relative(folder, path.join(entry.parentPath, entry.name)).replaceAll("\\", "/");
    const isMatch = entry.isFile() && found.startsWith(before) && found.endsWith(after);
    return isMatch
      ? [[subpath.replace(PATTERN, found.slice(before.length, found.length - after.length)), found] as const]
      : [];
  });
}

/** Every specifier the package in `folder` exports, with the file it leads to. */
export function exportTargets({
  folder,
  manifest,
  conditions
}: {
  folder: string;
  manifest: Record<string, unknown>;
  conditions: ReadonlySet<string>;
}) {
  if (manifest["exports"] === undefined) {
    const entry = [manifest["svelte"], manifest["module"], manifest["main"]].find(field => typeof field === "string");
    return typeof entry === "string" ? [["", path.posix.normalize(entry)] as const] : [];
  }

  return subpathsOf(manifest["exports"]).flatMap(([key, value]) => {
    const file = conditionalTarget({
      value,
      conditions
    });
    if (file === null) {
      return [];
    }

    const subpath = key.slice(ROOT_SUBPATH.length);
    return key.includes(PATTERN)
      ? expandPattern({
          folder,
          subpath,
          file
        })
      : [[subpath, path.posix.normalize(file)] as const];
  });
}
