import assert from "node:assert/strict";
import { test } from "node:test";

import { insetLine, InsetPlacement } from "./inset-placement.ts";

const span = {
  start: {
    line: 4
  },
  end: {
    line: 9
  }
};

test("below goes under the last line, above under the one before the first", () => {
  assert.equal(
    insetLine({
      lines: span,
      placement: InsetPlacement.BELOW
    }),
    9
  );
  assert.equal(
    insetLine({
      lines: span,
      placement: InsetPlacement.ABOVE
    }),
    3
  );
});

test("above the first line is -1", () => {
  assert.equal(
    insetLine({
      lines: 0,
      placement: "above"
    }),
    -1
  );
});
