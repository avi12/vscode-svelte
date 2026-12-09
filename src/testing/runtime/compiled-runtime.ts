// The loader runtime as `install` writes it: every module compiled to `CommonJS`, once per test process
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { compileRuntime } from "#shared/native/compile-runtime.ts";

const RUNTIME_SOURCE = fileURLToPath(new URL("../../runtime/", import.meta.url));
const SOURCE_FOLDER = path.join("src", "runtime");

let compiled: string | undefined;

function compile() {
  const folder = mkdtempSync(path.join(tmpdir(), "vscode-svelte-runtime-"));
  process.once("exit", () =>
    rmSync(folder, {
      recursive: true,
      force: true
    })
  );
  const runtime = path.join(folder, SOURCE_FOLDER);
  cpSync(RUNTIME_SOURCE, runtime, { recursive: true });
  compileRuntime({ folder });
  return runtime;
}

/** Copies the compiled runtime, without its sources, into `target`. */
export function installRuntime(target: string) {
  compiled ??= compile();
  cpSync(compiled, target, {
    recursive: true,
    filter: source => !source.endsWith(".ts")
  });
}
