// Writes `src/runtime/shared/css-data/keywords.generated.ts` and `src/lib/css-data/missing.generated.json` from
// intellij-svelte's `css-keywords.json`, the one home of the descriptions and links of CSS keywords. The JSON is VS Code
// `css.customData` of the properties VS Code's own data lacks, which is all customData can add: for a name the built-in
// service lists, its own data wins. `--check` fails when a copy differs; without the checkout beside this one it says so
// and passes. Run through `bun run gen:css-data`
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import * as z from "zod";

import { headerOf, runGenerator, withHyphens } from "#generate";

const SOURCE = fileURLToPath(
  new URL("../../../intellij-svelte/host/src/main/resources/intellij-svelte/css-keywords.json", import.meta.url)
);
const BUILTIN = fileURLToPath(
  new URL("../../../intellij-svelte/node_modules/@vscode/web-custom-data/data/browsers.css-data.json", import.meta.url)
);
const TARGET = fileURLToPath(new URL("../../src/runtime/shared/css-data/keywords.generated.ts", import.meta.url));
const MISSING = fileURLToPath(new URL("../../src/lib/css-data/missing.generated.json", import.meta.url));
const REFERENCE_LABEL = "MDN Reference";
const MDN_PAGE = "https://developer.mozilla.org/docs/Web/CSS/";
const CUSTOM_DATA_VERSION = 1.1;

const keywordsSchema = z.object({
  properties: z.record(
    z.string(),
    z.object({
      url: z.string(),
      values: z.record(z.string(), z.string()),
      anchors: z.record(z.string(), z.string()).optional()
    })
  )
});
const builtinSchema = z.object({
  properties: z.array(
    z.object({
      name: z.string()
    })
  )
});

function text() {
  // This repository writes a hyphen where the text has a dash
  return withHyphens(readFileSync(SOURCE, "utf8").trim());
}

function generated() {
  return `${headerOf({
    command: "gen:css-data",
    source: "intellij-svelte's css-keywords.json"
  })}export const CSS_KEYWORDS = ${text()} as const;\n`;
}

/** `css.customData` of the properties the built-in data does not list, with references; absent without the built-in data. */
function missing() {
  if (!existsSync(BUILTIN)) {
    return undefined;
  }

  const listed = new Set(
    builtinSchema.parse(JSON.parse(readFileSync(BUILTIN, "utf8"))).properties.map(({ name }) => name)
  );
  const { properties } = keywordsSchema.parse(JSON.parse(text()));
  const lacking = Object.entries(properties)
    .filter(([name]) => !listed.has(name))
    .sort(([first], [second]) => first.localeCompare(second))
    .map(([name, property]) => ({
      name,
      references: [
        {
          name: REFERENCE_LABEL,
          url: property.url
        }
      ],
      values: Object.entries(property.values).map(([value, description]) => {
        const page = property.anchors?.[value];
        return {
          name: value,
          description,
          references: [
            {
              name: REFERENCE_LABEL,
              url: page === undefined ? property.url : `${MDN_PAGE}${page}#${value}`
            }
          ]
        };
      })
    }));
  return `${JSON.stringify(
    {
      version: CUSTOM_DATA_VERSION,
      properties: lacking
    },
    undefined,
    2
  )}\n`;
}

runGenerator({
  name: "css-data",
  source: SOURCE,
  outputs: () =>
    new Map([
      [TARGET, generated()],
      [MISSING, missing()]
    ])
});
