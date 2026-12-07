import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const { modulesNaming, modulesReading } = createRequire(import.meta.url)("./named-files.cjs");

/** Modules of no file, as in a web extension host, whose code is what is read. */
const modules = [
  {
    id: "icon",
    file: "none/icon.ts",
    code: 'joinPath(extensionUri, "public", "icon.svg")'
  },
  {
    id: "template",
    file: "none/template.ts",
    code: "asAbsolutePath(`templates/${name}.html`)"
  },
  {
    id: "other",
    file: "none/other.ts",
    code: "export const templatesCount = 1;"
  }
];

test("a module that names a file reads it", () => {
  assert.deepEqual(
    modulesReading({
      modules,
      files: ["public/icon.svg"]
    }),
    ["icon"]
  );
});

test("a file nothing names is read by what names its folder", () => {
  assert.deepEqual(
    modulesReading({
      modules,
      files: ["templates/row.html"]
    }),
    ["template"]
  );
  assert.deepEqual(
    modulesReading({
      modules,
      files: ["media/new.png", "grammar.wasm"]
    }),
    []
  );
});

test("bundles are matched by their names alone", () => {
  assert.deepEqual(
    modulesNaming({
      modules,
      files: ["out/templates/lint.cjs"]
    }),
    []
  );
});
