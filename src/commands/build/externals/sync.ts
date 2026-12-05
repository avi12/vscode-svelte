// Makes a folder hold exactly the files of the placed packages, copying only what changed
import { copyFile, mkdir, readdir, rm, stat, utimes } from "node:fs/promises";
import path from "node:path";

import type { Placement } from "./closure.ts";
import { MODULES_FOLDER } from "./packages.ts";

/** The files under `folder`, relative to it, without those under a folder named `skip`. */
async function filesUnder({ folder, skip }: { folder: string; skip?: string }) {
  const entries = await readdir(folder, {
    recursive: true,
    withFileTypes: true
  });
  const files = await Promise.all(
    entries.map(async entry => {
      const full = path.join(entry.parentPath, entry.name);
      const file = path.relative(folder, full);
      const isSkipped = skip !== undefined && file.split(path.sep).includes(skip);
      const isLeftOut = isSkipped || entry.isDirectory();
      if (isLeftOut) {
        return [];
      }

      const isLinkedFolder = entry.isSymbolicLink() && (await stat(full)).isDirectory();
      return isLinkedFolder ? [] : [file];
    })
  );
  return files.flat();
}

/** How far apart two times of change may be for one set from the other, which a file system rounds. */
const TIME_ROUNDING_MS = 2;

/** Copies `from` to `to` unless its size and time of change are the same already. */
async function copyChanged({ from, to }: { from: string; to: string }) {
  const source = await stat(from);
  const target = await stat(to).catch(() => undefined);
  const isSame = target?.size === source.size && Math.abs(target.mtimeMs - source.mtimeMs) < TIME_ROUNDING_MS;
  if (isSame) {
    return;
  }

  await mkdir(path.dirname(to), { recursive: true });
  await copyFile(from, to);
  await utimes(to, source.atime, source.mtime);
}

/**
 * Copies each placed package into `modules` and removes what else is there, `kept` aside. Returns the copied files,
 * absolute.
 */
export async function syncPackages({
  modules,
  placements,
  kept
}: {
  modules: string;
  placements: readonly Placement[];
  kept: string;
}) {
  const copies = await Promise.all(
    placements.map(async ({ source, target }) => {
      const files = await filesUnder({
        folder: source,
        // Its dependencies are placed on their own
        skip: MODULES_FOLDER
      });
      return files.map(file => ({
        from: path.join(source, file),
        to: path.join(target, file)
      }));
    })
  );
  const wanted = copies.flat();
  const targets = new Set([...wanted.map(({ to }) => to), path.join(modules, kept)]);
  const present = await filesUnder({ folder: modules });
  const stale = present.map(file => path.join(modules, file)).filter(file => !targets.has(file));
  await Promise.all(stale.map(file => rm(file, { force: true })));
  await Promise.all(wanted.map(copyChanged));
  return wanted.map(({ to }) => to);
}
