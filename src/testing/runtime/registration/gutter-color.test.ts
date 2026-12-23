import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

import webref from "@webref/css/css.json" with { type: "json" };
import type * as vscodeTypes from "vscode";

import type * as textModule from "#runtime/entrypoints/gutter/gutter-text.ts";
import { fakeOf } from "#testing/runtime/fake-of.ts";

const load = createRequire(import.meta.url);
const { colorOf }: typeof textModule = load("#runtime/entrypoints/gutter/gutter-text.ts");

class ThemeColor {
  readonly id: string;

  constructor(id: string) {
    this.id = id;
  }
}

/** What the text of a gutter line is handed to VS Code as. */
function drawn(color: string) {
  return colorOf({
    vscode: fakeOf<typeof vscodeTypes>({ ThemeColor }),
    color
  });
}

/** The words among the alternatives of a type of the CSS standards. */
function wordsOf(type: string) {
  const syntax = webref.types.find(({ name }) => name === type)?.syntax ?? "";
  return syntax.split(" | ").filter(word => !word.startsWith("<"));
}

test("every CSS colour of a gutter text reaches VS Code as written", () => {
  const words = ["named-color", "system-color", "deprecated-color"].flatMap(wordsOf);
  assert.ok(words.includes("rebeccapurple") && words.includes("AccentColor") && words.includes("ThreeDFace"));
  const colors = [
    ...words,
    "currentColor",
    "transparent",
    "#f00",
    "rgb(255 0 0)",
    "oklch(.7 .1 2)",
    "color(srgb 1 0 0)",
    "color-mix(in oklab, red, blue)",
    "light-dark(red, blue)",
    "contrast-color(red)",
    "var(--vscode-charts-red)"
  ];
  assert.deepEqual(
    colors.filter(color => drawn(color) !== color),
    []
  );
});

test("anything else is the id of a theme colour, with a dot or without", () => {
  for (const id of ["charts.blue", "label.foreground", "foreground", "focusBorder", "myExtensionAccent"]) {
    assert.deepEqual(drawn(id), new ThemeColor(id));
  }
});
