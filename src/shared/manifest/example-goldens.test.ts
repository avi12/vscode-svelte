import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { collectDeclarations } from "#commands/build/declared/declarations.ts";
import { loadConfig } from "#commands/load-config.ts";

const REPOSITORY = fileURLToPath(new URL("../../..", import.meta.url));
const EXAMPLES = path.join(REPOSITORY, "examples");
/** What each example declares; the tests of `vscode-build` and `vscode-dev` write and read the manifests from these. */
const FIXTURES = path.join(REPOSITORY, "tooling/contract/manifest");
/** Set to rewrite the fixtures from what the examples declare now, then run `cargo test -p vscode-build` with it. */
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
  test(`${name}: what its entrypoints declare is what the golden manifest is written from`, async () => {
    const root = path.join(EXAMPLES, name);
    const { declared, skipped } = await collectDeclarations({
      root,
      config: await loadConfig(root)
    });
    assert.equal(skipped, undefined);
    const fixture = path.join(FIXTURES, name);
    if (process.env[UPDATE_ENV] !== undefined) {
      mkdirSync(fixture, { recursive: true });
      writeFileSync(path.join(fixture, "declared.json"), jsonText(declared));
    }

    assert.deepEqual(asJson(declared), read(path.join(fixture, "declared.json")));
  });
}
