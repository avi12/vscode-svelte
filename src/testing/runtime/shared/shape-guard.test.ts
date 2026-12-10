import assert from "node:assert/strict";
import test from "node:test";

import { isResource } from "#runtime/live/kept/api-guards.ts";

test("a shape guard reads only the members it names, since a getter of a proposed API throws", () => {
  const item = {
    dispose() {},
    get text2(): never {
      throw new Error("CANNOT use API proposal");
    }
  };
  assert.ok(isResource(item));
});
