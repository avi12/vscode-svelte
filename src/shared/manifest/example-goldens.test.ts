import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { collectDeclarations } from "#commands/build/declared/declarations.ts";
import { loadConfig } from "#commands/load-config.ts";

import { withDeclarations } from "./declared.ts";

const REPOSITORY = fileURLToPath(new URL("../../..", import.meta.url));
const EXAMPLES = path.join(REPOSITORY, "examples");
/** Both manifest writers, this one and `vscode-dev`'s, are held to these files. */
const FIXTURES = path.join(REPOSITORY, "tooling/contract/manifest");
/** Set to rewrite the fixtures from what the examples declare now; review the diff before committing. */
const UPDATE_ENV = "UPDATE_MANIFEST_GOLDENS";
const JSON_INDENT = 2;
const EXAMPLE_NAMES = [
  "bookmark-tree",
  "counter-view",
  "editor-tabs",
  "graphics",
  "host-only",
  "language-lab",
  "markdown-badges",
  "notebook-lab",
  "platform-apis",
  "repo-radar",
  "theme-lab",
  "ui-kit"
];

function read(file: string) {
  return JSON.parse(readFileSync(file, "utf8"));
}

/** The value as a file holds it: an `undefined` key is no key. */
function asJson(value: unknown) {
  return JSON.parse(JSON.stringify(value));
}

function jsonText(value: unknown) {
  return `${JSON.stringify(value, null, JSON_INDENT)}\n`;
}

for (const name of EXAMPLE_NAMES) {
  test(`${name}: what its entrypoints declare, written into its package.json, is the golden manifest`, async () => {
    const root = path.join(EXAMPLES, name);
    const { declared, skipped } = await collectDeclarations({
      root,
      config: await loadConfig(root)
    });
    assert.equal(skipped, undefined);
    const written = withDeclarations({
      source: read(path.join(root, "package.json")),
      declared
    });
    const fixture = path.join(FIXTURES, name);
    if (process.env[UPDATE_ENV] !== undefined) {
      mkdirSync(fixture, { recursive: true });
      writeFileSync(path.join(fixture, "declared.json"), jsonText(declared));
      writeFileSync(path.join(fixture, "expected.package.json"), jsonText(written));
    }

    assert.deepEqual(asJson(declared), read(path.join(fixture, "declared.json")));
    assert.deepEqual(asJson(written), read(path.join(fixture, "expected.package.json")));
  });
}
