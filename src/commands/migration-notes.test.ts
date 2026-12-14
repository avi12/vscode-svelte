import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { migrationWarnings } from "./migration-notes.ts";

test("the old names of the table are named, with what replaces them", () => {
  const root = mkdtempSync(path.join(tmpdir(), "notes-"));
  mkdirSync(path.join(root, "entrypoints"));
  writeFileSync(
    path.join(root, "entrypoints", "hi.ts"),
    'import { defineExtension } from "vscode-svelte/entrypoint";\nexport default defineExtension({ activate() {} });\n'
  );
  writeFileSync(path.join(root, "vscode-svelte.config.ts"), "export const config = {};\n");
  const found = migrationWarnings(root).join("\n");
  assert.match(found, /vscode-svelte\/entrypoint is now vscode-svelte\/entrypoints/u);
  assert.match(found, /defineExtension is now defineBackground/u);
  assert.match(found, /exports its config by default/u);
});

test("a migrated extension has nothing to say", () => {
  assert.deepEqual(migrationWarnings(mkdtempSync(path.join(tmpdir(), "notes-"))), []);
});
