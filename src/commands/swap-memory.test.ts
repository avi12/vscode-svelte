import assert from "node:assert/strict";
import { test } from "node:test";

import { swapMemory } from "#entrypoint/swap-memory.ts";

test("what one version keeps, the next takes once", () => {
  swapMemory("test").keep(1);

  assert.equal(swapMemory("test").take(), 1);
  assert.equal(swapMemory("test").take(), undefined);
});
