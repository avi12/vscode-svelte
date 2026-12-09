import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { answerSchema } from "#commands/tasks/answer.ts";

const FIXTURES = fileURLToPath(new URL("../../../tooling/contract/answer", import.meta.url));

test("each answer fixture, which the Rust side reads too, reads as the answer's schema", () => {
  const files = readdirSync(FIXTURES);
  assert.deepEqual(files.toSorted(), ["full.json", "minimal.json", "not-asked.json"]);
  for (const file of files) {
    const parsed = answerSchema.safeParse(JSON.parse(readFileSync(path.join(FIXTURES, file), "utf8")));
    assert.ok(parsed.success, `${file}: ${parsed.error?.message}`);
  }
});
