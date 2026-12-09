// What the compiler reads and writes on disk: whether a path is a file, a file's digest, a stub

import { statSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { sha256Hex } from "./hash.ts";
import { stubFileOf } from "./stub-names.ts";

/**
 *
 */
export function isFile(file: string) {
  return (
    path.isAbsolute(file) &&
    statSync(file, {
      throwIfNoEntry: false
    })?.isFile() === true
  );
}

/**
 *
 */
export async function digestOf(file: string) {
  return sha256Hex(await readFile(file).catch(() => ""));
}

/**
 * Writes the stub that holds `id`.
 * @returns The stub's file
 */
export async function writeStub({ stubFolder, id }: { stubFolder: string; id: string }): Promise<string> {
  const stub = stubFileOf({
    stubFolder,
    id
  });
  await writeFile(stub, id);
  return stub;
}
