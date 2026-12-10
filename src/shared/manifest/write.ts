// Writes what the entrypoints declare into `package.json`, beside the hand-written contributions. `vscode-dev build
// manifest` merges and writes it, in Rust; the manifest records what was written, so a declaration that is gone takes
// its contribution with it
import * as z from "zod";

import { runNative } from "#shared/native/native-run.ts";

import type { Declarations } from "./model.ts";

const writtenSchema = z.object({ isChanged: z.boolean() });

/**
 * Writes `declared` into the manifest in `root`, only when that changes it.
 *
 * @throws {Error} When two entrypoints place the same menu entry, or the manifest cannot be read or written.
 */
export function writeDeclarations({ root, declared }: { root: string; declared: Declarations }) {
  return runNative({
    args: ["build", "manifest"],
    root,
    request: declared,
    schema: writtenSchema
  });
}
