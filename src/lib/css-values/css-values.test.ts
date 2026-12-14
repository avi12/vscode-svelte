import assert from "node:assert/strict";
import { test } from "node:test";

import { functionsOf, splitTopLevel } from "#runtime/shared/css-values/args.generated.ts";

import { cssValuePictures, valuePicture } from "./index.ts";

test("arguments split at top-level commas only", () => {
  assert.deepEqual(splitTopLevel({ text: "red, rgb(0, 0, 0) 50%, blue" }), ["red", "rgb(0, 0, 0) 50%", "blue"]);
  assert.deepEqual(
    functionsOf("url(a) linear-gradient(red, rgb(1 2 3))").map(call => call.name),
    ["url", "linear-gradient"]
  );
});

test("each kind of value draws a picture", () => {
  const cases: readonly [string, string, RegExp][] = [
    ["background", "linear-gradient(to right, red, blue 80%)", /<linearGradient/u],
    ["background-image", "radial-gradient(circle at 30% 40%, #fff, #000)", /<radialGradient/u],
    ["background-image", "conic-gradient(from 90deg, #f00, #00f)", /<path d="M/u],
    ["box-shadow", "0 4px 8px rgba(0,0,0,.4), inset 0 1px 2px red", /<feGaussianBlur/u],
    ["transform", "rotate(20deg) scale(1.2)", /rotate\(20\) scale\(1.2 1.2\)/u],
    ["filter", "blur(2px) sepia(50%)", /<feGaussianBlur stdDeviation="1"/u],
    ["clip-path", "polygon(50% 0%, 100% 100%, 0% 100%)", /<polygon/u],
    ["transition", "all 1s cubic-bezier(0.4, 0, 0.2, 1)", /<path d="M20 34 C/u],
    ["transition-timing-function", "steps(3, end)", /<path d="M20 34 L20 34/u]
  ];
  for (const [property, value, expected] of cases) {
    assert.match(
      valuePicture({
        property,
        value
      }) ?? "",
      expected,
      `${property}: ${value}`
    );
  }

  assert.equal(
    valuePicture({
      property: "color",
      value: "red"
    }),
    undefined
  );
});

test("a scale sets the drawn size", () => {
  assert.match(
    valuePicture({
      property: "filter",
      value: "blur(2px)",
      scale: 3
    }) ?? "",
    /width="192" height="120"/u
  );
});

test("pictures are found in a stylesheet, a style block and a style attribute", () => {
  const sheet =
    "a {\n  box-shadow: 0 1px 2px red,\n    0 2px 4px blue;\n  color: red;\n  font-family: 'Segoe UI', sans-serif;\n}";
  const [shadow, font] = cssValuePictures({
    text: sheet,
    path: "a.scss"
  });
  assert.equal(shadow?.property, "box-shadow");
  assert.equal(sheet.slice(shadow?.start, shadow?.end), "0 1px 2px red,\n    0 2px 4px blue");
  assert.equal(font?.property, "font-family");
  const svelte =
    '<div style="filter: blur(2px)"></div>\n<style>\n  .a { background: linear-gradient(red, blue); }\n</style>';
  assert.deepEqual(
    cssValuePictures({
      text: svelte,
      path: "a.svelte"
    }).map(item => item.property),
    ["filter", "background"]
  );
  assert.deepEqual(
    cssValuePictures({
      text: "<script>const a = { filter: blur(2px) }</script>",
      path: "a.svelte"
    }),
    []
  );
});

test("a font shorthand and a family list draw the sample in the font", () => {
  const shorthand =
    valuePicture({
      property: "font",
      value: "italic 700 14px/1.2 'Segoe UI', sans-serif"
    }) ?? "";
  assert.match(shorthand, /font-family="'Segoe UI', sans-serif"/u);
  assert.match(shorthand, /font-weight="700"/u);
  assert.match(shorthand, /font-style="italic"/u);
});
