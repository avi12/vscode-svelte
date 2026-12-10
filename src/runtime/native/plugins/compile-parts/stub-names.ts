// A module that is no file is served as a stub, a file that holds its id; this names it

import path from "node:path";

import { sha256Hex } from "./hash.ts";
import { slashed } from "./module-ids.ts";

export const STUB_SUFFIX = ".vite-virtual";
const STUB_NAME_LENGTH = 16;

/** The file name of the stub that stands in for a module id. */
export function stubNameOf(id: string) {
  return sha256Hex(id).slice(0, STUB_NAME_LENGTH) + STUB_SUFFIX;
}

/** Where the stub for a module id is kept. */
export function stubFileOf({ stubFolder, id }: { stubFolder: string; id: string }) {
  return slashed(path.join(stubFolder, stubNameOf(id)));
}

/** Whether a file is one of the stubs. */
export function isStub(file: string) {
  return file.endsWith(STUB_SUFFIX);
}
