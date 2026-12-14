import assert from "node:assert/strict";
import { test } from "node:test";

import { svgDataUri } from "#runtime/shared/svg-data-uri.ts";

test("an svg becomes the base64 data URI Buffer would make, of any length and any text", () => {
  for (const svg of ["<svg/>", "a", "ab", "abc", "é€😀x", ""]) {
    assert.equal(svgDataUri(svg), `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`);
  }
});
