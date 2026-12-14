import assert from "node:assert/strict";
import { test } from "node:test";

import { exactPins, pinDrift } from "./pins.ts";

test("reads plain and table pins, and names the crates that differ from the sibling", () => {
  const own = 'tokio = { version = "=1.54.1", features = ["sync"] }\nindexmap = "=2.15.0"\nserde = "1"';
  const sibling = 'tokio = { version = "=1.54.2" }\nindexmap = "=2.15.0"';
  assert.deepEqual(
    [...exactPins(own)],
    [
      ["tokio", "1.54.1"],
      ["indexmap", "2.15.0"]
    ]
  );
  assert.deepEqual(
    pinDrift({
      own,
      sibling
    }),
    ["tokio: =1.54.1 here, =1.54.2 in intellij-svelte"]
  );
  assert.deepEqual(
    pinDrift({
      own: sibling,
      sibling
    }),
    []
  );
});
