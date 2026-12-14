// Where a download may be written: names that stay inside their folder, through no link, over no file
import { constants } from "node:fs";
import { copyFile, link, lstat, mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { Platform } from "#web/core/platform.ts";

import { filenameSegments, sanitizeFilename } from "./filename-rules.generated.ts";

export { suggestedFilename as suggestedName } from "./filename-rules.generated.ts";

/** The segments of `filename`, which must be relative and free of `..`; throws Chrome's "Invalid filename". */
export function safeSegments(filename: string) {
  const segments = filenameSegments(filename);
  if (segments === undefined) {
    throw new Error("Invalid filename");
  }

  return segments;
}

const MOST_COPIES = 10_000;
const EXISTS = "EEXIST";

/** Makes the folders of `segments` under `root`, refusing one that is a link out of it. */
export async function prepareTarget({ root, segments }: { root: string; segments: string[] }) {
  await mkdir(root, { recursive: true });
  let folder = root;
  for (const segment of segments.slice(0, -1)) {
    folder = path.join(folder, segment);
    await mkdir(folder, { recursive: true });

    if ((await lstat(folder)).isSymbolicLink()) {
      throw new Error("Invalid filename");
    }
  }
  return path.join(folder, segments.at(-1) ?? sanitizeFilename(""));
}

/** Whether anything is at the path. */
export async function isTaken(file: string) {
  try {
    await lstat(file);
    return true;
  } catch {
    return false;
  }
}

function isExisting(error: unknown) {
  return error instanceof Error && "code" in error && error.code === EXISTS;
}

/** Moves `part` to `target` only if nothing is there, in one step; answers whether it did. */
async function moveIfFree({ part, target }: { part: string; target: string }) {
  try {
    await link(part, target);
  } catch (error) {
    if (isExisting(error)) {
      return false;
    }

    // A file system without hard links
    try {
      await copyFile(part, target, constants.COPYFILE_EXCL);
    } catch (copyError) {
      if (isExisting(copyError)) {
        return false;
      }

      throw copyError;
    }
  }
  await unlink(part);
  return true;
}

/** Moves `part` to `target`, or to `name (1).ext` and on while that is taken; answers the path. */
export async function moveToFree({ part, target }: { part: string; target: string }) {
  const { dir, name, ext } = path.parse(target);
  for (let i = 0; i < MOST_COPIES; i++) {
    const candidate = i === 0 ? target : path.join(dir, `${name} (${i})${ext}`);
    const isMoved = await moveIfFree({
      part,
      target: candidate
    });
    if (isMoved) {
      return candidate;
    }
  }
  throw new Error("No free file name");
}

/** Marks a file as from the internet, so Windows warns before running it. */
export async function markFromWeb(file: string) {
  if (process.platform !== Platform.WINDOWS) {
    return;
  }

  try {
    await writeFile(`${file}:Zone.Identifier`, "[ZoneTransfer]\r\nZoneId=3\r\n");
  } catch (error) {
    // Only NTFS has the stream
    console.warn(`Could not mark ${file} as downloaded`, error);
  }
}
