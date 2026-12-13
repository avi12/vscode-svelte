import assert from "node:assert/strict";
import test from "node:test";

import { CURSORS } from "./cursors.generated.ts";
import { drawingOf, VENDOR_PREFIXES, withoutVendorPrefix } from "./vendor.generated.ts";

test("every vendor prefix comes off, and a value without one stays", () => {
  for (const prefix of VENDOR_PREFIXES) {
    assert.equal(withoutVendorPrefix(`${prefix}grab`), "grab");
  }
  assert.equal(withoutVendorPrefix("grab"), "grab");
  assert.equal(withoutVendorPrefix("-custom-grab"), "-custom-grab");
});

test("a prefixed value shares the drawing of its twin, not a copy", () => {
  const grab = CURSORS.get("grab");
  assert.ok(grab !== undefined);
  for (const prefix of VENDOR_PREFIXES) {
    assert.equal(
      drawingOf({
        drawings: CURSORS,
        value: `${prefix}grab`
      }),
      grab
    );
  }
});

test("a value with no drawing of its own or of a twin has none", () => {
  assert.equal(
    drawingOf({
      drawings: CURSORS,
      value: "-webkit-nothing"
    }),
    undefined
  );
});
