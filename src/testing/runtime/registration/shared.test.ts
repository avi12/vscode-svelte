import assert from "node:assert/strict";
import { test } from "node:test";

import { defineShared } from "#entrypoint/registrations/shared.ts";

test("shared state is made once for an extension's context and is another for the next", () => {
  let made = 0;
  const shared = defineShared(() => ({ id: ++made }));
  const first = JSON.parse("{}");
  const second = JSON.parse("{}");
  assert.equal(shared(first), shared(first));
  assert.notEqual(shared(first), shared(second));
  assert.equal(made, 2);
});
