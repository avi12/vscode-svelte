// A command of `vscode-dev` that answers in JSON and ends
import { spawnSync } from "node:child_process";

import type * as z from "zod";

import { runnableCopy } from "#runtime/native/runnable-copy.ts";
import { Binary, ensureServerBinary } from "#shared/native/native-binary.ts";

/** One command to run. */
interface NativeRun<Schema extends z.ZodType> {
  args: readonly string[];
  /** The extension folder, which it runs in. */
  root: string;
  /** What it reads on standard input, as JSON. */
  request?: object;
  /** What it prints. */
  schema: Schema;
}

/**
 * What `vscode-dev` answers.
 *
 * @throws {Error} When `vscode-dev` cannot be built or run, or fails, with what it said.
 */
export function runNative<Schema extends z.ZodType>({ args, root, request, schema }: NativeRun<Schema>) {
  // A copy, so `cargo` can build the next one while this one runs
  const program = runnableCopy({ binary: ensureServerBinary({ name: Binary.DEV }) });
  const { status, stdout, stderr, error } = spawnSync(program, args, {
    cwd: root,
    encoding: "utf8",
    ...(request === undefined ? {} : { input: JSON.stringify(request) })
  });
  const hasFailed = error !== undefined || status !== 0;
  if (hasFailed) {
    throw new Error(error?.message ?? stderr.trim());
  }

  return schema.parse(JSON.parse(stdout));
}
