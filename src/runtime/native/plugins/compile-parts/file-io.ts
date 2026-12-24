// What the compiler reads and writes on disk: whether a path is a file, a file's digest, a stub

import { statSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { sha256Hex } from "./hash.ts";
import { stubFileOf } from "./stub-names.ts";

/** Whether a path names an existing file. */
export function isFile(file: string) {
  return (
    path.isAbsolute(file) &&
    statSync(file, {
      throwIfNoEntry: false
    })?.isFile() === true
  );
}

/** The digest of a file that is not there, which no contents have. */
export const ABSENT = "";

/** A digest of a file's contents, or {@link ABSENT} when it cannot be read. */
export async function digestOf(file: string) {
  return readFile(file).then(sha256Hex, () => ABSENT);
}

/**
 * Writes the stub that holds `id`.
 * @returns The stub's file
 */
export async function writeStub({ stubFolder, id }: { stubFolder: string; id: string }) {
  const stub = stubFileOf({
    stubFolder,
    id
  });
  await writeFile(stub, id);
  return stub;
}
