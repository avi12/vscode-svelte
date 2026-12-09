import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { lineSchema } from "#commands/web-dev/run.ts";

const FIXTURES = fileURLToPath(new URL("../../../tooling/contract/bridge", import.meta.url));

test("each line fixture, which the Rust side writes the same way, reads as the bridge's line", () => {
  const files = readdirSync(FIXTURES);
  assert.deepEqual(files.toSorted(), ["restart.json", "swap.json"]);
  for (const file of files) {
    const parsed = lineSchema.parse(JSON.parse(readFileSync(path.join(FIXTURES, file), "utf8")));
    assert.equal(parsed.isRestartNeeded, file === "restart.json");
  }
});
