// A copy of an installed package outside `node_modules`, which the dev servers then compile and watch as a project's
// own sources. Only what differs is written, so a running server swaps exactly what an upgrade changed
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { MODULES_FOLDER } from "#commands/build/externals/packages.ts";

const MIRRORS_FOLDER = "vscode-svelte-sources";
const PACKAGE_COPY = "package";
const KEY_LENGTH = 12;

/** The files of a package, its own dependencies left out, relative to it. */
function filesOf(folder: string) {
  return readdirSync(folder, {
    recursive: true,
    withFileTypes: true
  }).flatMap(entry => {
    const file = path.relative(folder, path.join(entry.parentPath, entry.name));
    const isOwn = entry.isFile() && !file.split(path.sep).includes(MODULES_FOLDER);
    return isOwn ? [file] : [];
  });
}

/** Makes `link` lead to `folder`, if there is one: a junction on Windows, which needs no privilege. */
function linkFolder({ folder, link }: { folder: string; link: string }) {
  let current: string | undefined;
  try {
    current = path.resolve(readlinkSync(link));
  } catch {
    current = undefined;
  }

  if (current === folder) {
    return;
  }

  if (current !== undefined) {
    unlinkSync(link);
  }

  if (existsSync(folder)) {
    symlinkSync(folder, link, "junction");
  }
}

function copyChanged({ from, to }: { from: string; to: string }) {
  const files = new Set(filesOf(from));
  for (const gone of filesOf(to).filter(file => !files.has(file))) {
    rmSync(path.join(to, gone));
  }

  for (const file of files) {
    const source = readFileSync(path.join(from, file));
    const copy = path.join(to, file);
    const isSame = existsSync(copy) && readFileSync(copy).equals(source);
    if (!isSame) {
      mkdirSync(path.dirname(copy), { recursive: true });
      writeFileSync(copy, source);
    }
  }
}

/**
 * Brings the copy of the package `name`, installed in `folder`, up to date for the extension at `root`. Its imports of
 * other packages resolve through links to where the installed one finds them.
 *
 * @returns The copy's folder.
 */
export function mirrorPackage({ root, name, folder }: { root: string; name: string; folder: string }) {
  const key = createHash("sha256").update(path.resolve(root)).digest("hex").slice(0, KEY_LENGTH);
  const base = path.join(realpathSync.native(tmpdir()), MIRRORS_FOLDER, key, name.replace("/", "+"));
  const copy = path.join(base, PACKAGE_COPY);
  mkdirSync(copy, { recursive: true });
  copyChanged({
    from: folder,
    to: copy
  });
  // The folder of the packages beside it, which a scoped name is two levels below
  linkFolder({
    folder: path.resolve(folder, ...name.split("/").map(() => "..")),
    link: path.join(base, MODULES_FOLDER)
  });
  linkFolder({
    folder: path.join(folder, MODULES_FOLDER),
    link: path.join(copy, MODULES_FOLDER)
  });
  return copy;
}
