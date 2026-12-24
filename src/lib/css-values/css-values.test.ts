import assert from "node:assert/strict";
import { test } from "node:test";

import { functionsOf, splitTopLevel } from "#runtime/shared/css-values/syntax/split.generated.ts";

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
    ["transform", "rotate(20deg) scale(1.2)", /matrix\(1\.1276 0\.4104 -0\.4104 1\.1276 0 0\)/u],
    ["filter", "blur(2px) sepia(50%)", /<feGaussianBlur stdDeviation="2"/u],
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

/** The property and the text of each value a picture was found for. */
function drawnIn({ text, path = "a.css" }: { text: string; path?: string }) {
  return cssValuePictures({
    text,
    path
  }).map(({ property, start, end }) => [property, text.slice(start, end)]);
}

test("a semicolon or a colon inside url(), a string or parentheses is part of the value", () => {
  const bare = "url(data:image/svg+xml;utf8,x), linear-gradient(red,blue)";
  assert.deepEqual(drawnIn({ text: `a{background:${bare}}` }), [["background", bare]]);
  const quoted = "url(\"data:image/svg+xml;utf8,<svg xmlns='a:b'>\") , linear-gradient(red, blue)";
  assert.deepEqual(drawnIn({ text: `a { color: red; background: ${quoted} }` }), [["background", quoted]]);
});

test("a comment is neither a declaration nor a part of a value", () => {
  assert.deepEqual(drawnIn({ text: "a{/* background: linear-gradient(red,blue) */ color:red}" }), []);
  assert.deepEqual(
    drawnIn({
      text: "a {\n  // filter: blur(2px);\n  color: red;\n}",
      path: "a.scss"
    }),
    []
  );
  assert.deepEqual(drawnIn({ text: "a{background: linear-gradient(red, /* ; */ blue) /* end */; color: red}" }), [
    ["background", "linear-gradient(red, /* ; */ blue)"]
  ]);
});

test("a custom property draws the gradient, the shadow or the easing it holds, and no other value", () => {
  const text = `:root {
    --Glow1: linear-gradient(red, blue);
    --lift: 0 1px 2px rgb(0 0 0 / 30%), inset 0 1px var(--line);
    --ease: cubic-bezier(.4, 0, .2, 1);
    --space: 4px 8px;
    --inset-top: 0 4px calc(1px + 2px);
    --edge: 1px solid red;
    --accent: red;
  }
  @function --fade(--to) { result: linear-gradient(red, blue); }`;
  assert.deepEqual(
    drawnIn({ text }).map(([property]) => property),
    ["--Glow1", "--lift", "--ease", "result"]
  );
});

test("an if() draws its first branch that has a picture", () => {
  const [first] = cssValuePictures({
    text: "a{background:if(style(--d): linear-gradient(red,blue); else: linear-gradient(lime,navy))}",
    path: "a.css"
  });
  assert.equal(first?.property, "background");
  assert.match(first?.svg ?? "", /rgba\(255,0,0,1\)/u);
  assert.doesNotMatch(first?.svg ?? "", /rgba\(0,255,0,1\)/u);
  const nested = "if(media(print): none; else: if(style(--x: 1): 0 1px 2px red; else: none))";
  assert.deepEqual(drawnIn({ text: `a { box-shadow: ${nested}; }` }), [["box-shadow", nested]]);
  assert.deepEqual(drawnIn({ text: "a { box-shadow: if(style(--x): none; else: none) }" }), []);
  const lift = "if(style(--x): none; else: if(print: none; else: 0 1px 2px red))";
  assert.deepEqual(drawnIn({ text: `a { --lift: ${lift}; --space: if(print: 4px; else: 4px 8px) }` }), [
    ["--lift", lift]
  ]);
});

test("nested rules, selectors and a parenthesis still to be closed leave the other declarations", () => {
  const text = `.a { &:hover { filter: blur(1px) } background: linear-gradient(red, blue; }
    .b:is(.c, .d) { transform: rotate(3deg); transform: rotate(4deg) }`;
  assert.deepEqual(
    drawnIn({ text }).filter(([property]) => property !== "background"),
    [
      ["filter", "blur(1px)"],
      ["transform", "rotate(3deg)"],
      ["transform", "rotate(4deg)"]
    ]
  );
});

test("an apostrophe in the text of a page hides nothing", () => {
  assert.deepEqual(
    drawnIn({
      text: "<p>don't</p><i style='filter: blur(2px); color: {color}; transform: rotate(3deg)'></i>",
      path: "a.svelte"
    }),
    [
      ["filter", "blur(2px)"],
      ["transform", "rotate(3deg)"]
    ]
  );
});
