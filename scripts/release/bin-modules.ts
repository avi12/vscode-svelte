// Writes the `.mjs` files the published command line starts from, whose types Node will not strip under
// `node_modules`. They are build output: `--clean` removes them
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import path from "node:path";

const SOURCE_FOLDER = path.resolve(import.meta.dirname, "..", "..", "src");
export const BIN_MODULES = ["launch", "register-typescript", "typescript-hook"] as const;

export function compileBinModules({ isClean = false } = {}) {
  for (const name of BIN_MODULES) {
    const output = path.join(SOURCE_FOLDER, `${name}.mjs`);
    if (isClean) {
      rmSync(output, { force: true });
    } else {
      writeFileSync(output, stripTypeScriptTypes(readFileSync(path.join(SOURCE_FOLDER, `${name}.ts`), "utf8")));
    }
  }
}

if (import.meta.main) {
  compileBinModules({ isClean: process.argv.includes("--clean") });
}
