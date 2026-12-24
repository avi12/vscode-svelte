import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { CONFIG_FILE } from "#shared/config.ts";
import { removeNatives } from "#testing/es/natives.ts";

import { loadConfig } from "./load-config.ts";

test("the configuration file may use what the newest JavaScript has and this Node lacks", async context => {
  removeNatives(["Iterator.zip", "Temporal", "Date.prototype.toTemporalInstant"]);
  const root = mkdtempSync(path.join(tmpdir(), "vscode-svelte-config-"));
  context.after(() =>
    rmSync(root, {
      recursive: true,
      force: true
    })
  );
  assert.equal((await loadConfig(root)).rootAlias, true);
  assert.ok(!("Temporal" in globalThis), "a project without the file needs none of it");

  writeFileSync(
    path.join(root, CONFIG_FILE),
    [
      'const [[month, start]] = Iterator.zip([[Temporal.PlainDate.from("2026-12-24").month], [new Date(0)]]);',
      "export default { maxOperationMinutes: month + start.toTemporalInstant().epochMilliseconds };",
      ""
    ].join("\n")
  );
  assert.equal((await loadConfig(root)).maxOperationMinutes, 12);
});
