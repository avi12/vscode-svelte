// API.md is what coding agents read, so every name the package exports must be in it
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import typescript from "typescript";
import * as z from "zod";

const REPOSITORY = new URL("../../", import.meta.url);
const entrySchema = z.union([z.string(), z.object({ default: z.string() })]);
const packageSchema = z.object({ exports: z.record(z.string(), entrySchema) });

function read(file: string) {
  return readFileSync(new URL(file, REPOSITORY), "utf8");
}

test("API.md names everything the package exports", () => {
  const { exports } = packageSchema.parse(JSON.parse(read("package.json")));
  const files = Object.values(exports)
    .map(entry => (typeof entry === "string" ? entry : entry.default))
    // Data files, such as `css-data/missing.json`, export no names
    .filter(entry => entry.endsWith(".ts"))
    .map(entry => fileURLToPath(new URL(entry, REPOSITORY)));
  const program = typescript.createProgram(files, {
    allowImportingTsExtensions: true,
    noEmit: true,
    module: typescript.ModuleKind.ESNext,
    moduleResolution: typescript.ModuleResolutionKind.Bundler,
    target: typescript.ScriptTarget.ESNext,
    skipLibCheck: true
  });
  const checker = program.getTypeChecker();
  const names = files.flatMap(file => {
    const source = program.getSourceFile(file);
    const symbol = source && checker.getSymbolAtLocation(source);
    assert.ok(symbol, file);
    return checker.getExportsOfModule(symbol).map(exported => exported.name);
  });
  const written = new Set(read("API.md").split(/[^\w$]+/u));
  assert.deepEqual(
    names.filter(name => name !== "default" && !written.has(name)),
    []
  );
});
