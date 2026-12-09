// The SHA-256 of a text, which names a stub and tells whether a file changed

import { createHash } from "node:crypto";

/** The SHA-256 of some contents, in hex. */
export function sha256Hex(contents: string | Uint8Array) {
  return createHash("sha256").update(contents).digest("hex");
}
