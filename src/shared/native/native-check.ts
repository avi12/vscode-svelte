// The checks of an extension, which `vscode-dev` runs in Rust, its one implementation of each, and prints as JSON
import { spawnSync } from "node:child_process";

import type * as z from "zod";

import { runnableCopy } from "#runtime/native/runnable-copy.cjs";
import { Binary, ensureServerBinary } from "#shared/native/native-binary.ts";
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

/**
 * What the check of the extension in `root` finds.
 *
 * @throws {Error} When `vscode-dev` cannot be built or run, or cannot read what it checks.
 */
export function runCheck<Schema extends z.ZodType>({ check, root, schema }: CheckRun<Schema>) {
  // A copy, so `cargo` can build the next one while this one runs
  const program = runnableCopy({ binary: ensureServerBinary({ name: Binary.DEV }) });
  const { status, stdout, stderr, error } = spawnSync(program, ["check", check, "--entrypoints", ENTRYPOINTS_FOLDER], {
    cwd: root,
    encoding: "utf8"
  });
  const hasFailed = error !== undefined || status !== 0;
  if (hasFailed) {
    throw new Error(error?.message ?? stderr.trim());
  }

  return schema.parse(JSON.parse(stdout));
}
