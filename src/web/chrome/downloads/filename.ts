// Where a download may be written: names that stay inside their folder, through no link, over no file
import { constants } from "node:fs";
import { copyFile, link, lstat, mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { Platform } from "#web/core/platform.ts";

import { DATA_PROTOCOL } from "./types.ts";

const SEPARATORS = /[/\\]/;
/** What no file name may hold: the characters Windows refuses, and control characters. */
const FORBIDDEN_CHARACTERS = /[<>:"|?*\p{Cc}]/gu;
const DEVICE_NAMES = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;
const TRAILING = /[. ]+$/;
const FALLBACK_NAME = "download";
const MOST_COPIES = 10_000;
const EXISTS = "EEXIST";

function isSafeSegment(segment: string) {
  return (
    segment !== "" &&
    !TRAILING.test(segment) &&
    segment.search(FORBIDDEN_CHARACTERS) === -1 &&
    !DEVICE_NAMES.test(segment)
  );
}

/** The segments of `filename`, which must be relative and free of `..`; throws Chrome's "Invalid filename". */
export function safeSegments(filename: string) {
  const segments = filename.split(SEPARATORS);
  if (!segments.every(isSafeSegment)) {
    throw new Error("Invalid filename");
  }

  return segments;
}

/** A name a server suggested, made harmless. */
function sanitizeName(suggested: string) {
  const name = suggested.split(SEPARATORS).at(-1)?.replace(FORBIDDEN_CHARACTERS, "_").replace(TRAILING, "") ?? "";
  if (name === "") {
    return FALLBACK_NAME;
  }

  return DEVICE_NAMES.test(name) ? `_${name}` : name;
}

function decodeName(name: string | undefined) {
  if (!name) {
    return undefined;
  }

  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

/** The name `Content-Disposition` or else the address gives. */
export function suggestedName({ disposition, url }: { disposition: string | null; url: string }) {
  const encoded = /filename\*\s*=\s*utf-8''([^;]+)/i.exec(disposition ?? "")?.[1];
  const plain = /filename\s*=\s*(?:"([^"]*)"|([^;]+))/i.exec(disposition ?? "");
  const address = URL.parse(url);
  const fromUrl = address?.protocol === DATA_PROTOCOL ? undefined : address?.pathname.split("/").at(-1);
  return sanitizeName(decodeName(encoded) ?? plain?.[1] ?? plain?.[2]?.trim() ?? decodeName(fromUrl) ?? "");
}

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
  return path.join(folder, segments.at(-1) ?? FALLBACK_NAME);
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
