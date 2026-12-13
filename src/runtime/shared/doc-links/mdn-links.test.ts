import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { mdnValueUrl } from "./mdn-links.generated.ts";

const BASE = "https://developer.mozilla.org/docs/Web/CSS/";

describe("mdnValueUrl", () => {
  const anchored = [
    ["display", "flex"],
    ["position", "sticky"],
    ["overflow", "hidden"],
    ["text-align", "center"],
    ["font-weight", "bold"],
    ["transition-timing-function", "ease-in"],
    ["border-style", "dashed"],
    ["list-style-type", "decimal"]
  ] as const;

  for (const [property, value] of anchored) {
    it(`anchors ${property}: ${value}`, () => {
      assert.equal(
        mdnValueUrl({
          property,
          value
        }),
        `${BASE}${property}#${value}`
      );
    });
  }

  it("falls back to the property page where MDN has no anchor per value", () => {
    assert.equal(
      mdnValueUrl({
        property: "cursor",
        value: "move"
      }),
      `${BASE}cursor`
    );
    assert.equal(
      mdnValueUrl({
        property: "transition-timing-function",
        value: "steps(3)"
      }),
      `${BASE}transition-timing-function`
    );
    assert.equal(
      mdnValueUrl({
        property: "display",
        value: "url(x)"
      }),
      `${BASE}display`
    );
  });

  it("links a property alone, and nothing for a custom property", () => {
    assert.equal(mdnValueUrl({ property: "cursor" }), `${BASE}cursor`);
    assert.equal(
      mdnValueUrl({
        property: "--cursor",
        value: "move"
      }),
      undefined
    );
  });
});
