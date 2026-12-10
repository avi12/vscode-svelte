// The checks of an extension, which `vscode-dev` runs in Rust, its one implementation of each, and prints as JSON
import type * as z from "zod";

import { runNative } from "#shared/native/native-run.ts";
import { ENTRYPOINTS_FOLDER } from "#shared/protocol.ts";

/** What `vscode-dev check` takes. */
export const Check = {
  MANIFEST: "manifest",
  I18N: "i18n",
  ENTRIES: "entries"
} as const;

/** One check to run. */
interface CheckRun<Schema extends z.ZodType> {
  check: (typeof Check)[keyof typeof Check];
  /** The extension folder. */
  root: string;
  /** What the check prints. */
  schema: Schema;
}

/** What the check of the extension in `root` finds; throws as {@link runNative} does. */
export function runCheck<Schema extends z.ZodType>({ check, root, schema }: CheckRun<Schema>) {
  return runNative({
    args: ["check", check, "--entrypoints", ENTRYPOINTS_FOLDER],
    root,
    schema
  });
}
