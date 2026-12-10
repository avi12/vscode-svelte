// What is read of a thrown value, which may be anything
import { membersOf } from "./shapes.ts";

/** The `code` of a failed file system call. */
export const ErrorCode = Object.freeze({
  MISSING: "ENOENT",
  EXISTS: "EEXIST"
} as const);

/** What a thrown value says: an error's message, anything else as text. */
export function messageOf(error: unknown) {
  return String(membersOf(error)["message"] ?? error);
}

/** The `code` Node puts on its errors, if there is one. */
export function codeOf(error: unknown) {
  const { code } = membersOf(error);
  return typeof code === "string" ? code : undefined;
}
