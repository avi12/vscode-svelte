// A module that is no file is served as a stub, a file that holds its id; this names it

import path from "node:path";

import { sha256Hex } from "./hash.ts";
import { slashed } from "./module-ids.ts";

export const STUB_SUFFIX = ".vite-virtual";
const STUB_NAME_LENGTH = 16;

/**
 *
 */
export function stubNameOf(id: string) {
  return sha256Hex(id).slice(0, STUB_NAME_LENGTH) + STUB_SUFFIX;
}

/** @returns The stub's file, with forward slashes */
export function stubFileOf({ stubFolder, id }: { stubFolder: string; id: string }): string {
  return slashed(path.join(stubFolder, stubNameOf(id)));
}

/**
 *
 */
export function isStub(file: string) {
  return file.endsWith(STUB_SUFFIX);
}
