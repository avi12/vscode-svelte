// The mirror of intellij-svelte's `css-keywords.json`, the one home of the descriptions and links of CSS keywords, and
// the `css.customData` of the names VS Code's own data lacks, which is all customData can add: for a name the built-in
// service lists, its own data wins
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import * as z from "zod";

import { headerOf, withHyphens } from "#generate";

import { missingCss } from "./custom-data/css.ts";
import { customDataText } from "./custom-data/text.ts";

const SOURCE = fileURLToPath(
  new URL("../../../intellij-svelte/host/src/main/resources/intellij-svelte/css-keywords.json", import.meta.url)
);
const TARGET = fileURLToPath(new URL("../../src/runtime/shared/css-data/keywords.generated.ts", import.meta.url));
const MISSING = fileURLToPath(new URL("../../src/lib/css-data/missing.generated.json", import.meta.url));

const keywordsSchema = z.object({
  properties: z.record(
    z.string(),
    z.object({
      values: z.record(z.string(), z.string())
    })
  )
});
function text() {
  // This repository writes a hyphen where the text has a dash
  return withHyphens(readFileSync(SOURCE, "utf8").trim());
}

function generated() {
  return `${headerOf({
    command: "gen:mirror",
    source: "intellij-svelte's css-keywords.json"
  })}export const CSS_KEYWORDS = ${text()} as const;\n`;
}

/** `css.customData` of the names VS Code's own data does not list; its keywords have the texts of the mirrored data. */
function missing() {
  const { properties } = keywordsSchema.parse(JSON.parse(text()));
  const sentences = Object.entries(properties).map(([name, { values }]) => [name, values] as const);
  return customDataText(missingCss(Object.fromEntries(sentences)));
}

/** The mirror of the data: what to write, from where. */
export const cssDataRow = {
  name: "css-data",
  source: SOURCE,
  outputs: () =>
    new Map([
      [TARGET, generated()],
      [MISSING, missing()]
    ])
};
