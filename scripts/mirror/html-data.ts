// The mirror of intellij-svelte's `html-attributes.json`, the one home of the descriptions and links of HTML attributes
// and their values, and the `html.customData` of the elements and attributes VS Code's own data lacks
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { headerOf, withHyphens } from "#generate";

import { missingHtml } from "./custom-data/html.ts";
import { customDataText } from "./custom-data/text.ts";

const SOURCE = fileURLToPath(
  new URL("../../../intellij-svelte/host/src/main/resources/intellij-svelte/html-attributes.json", import.meta.url)
);
const TARGET = fileURLToPath(new URL("../../src/runtime/shared/html-data/attributes.generated.ts", import.meta.url));
const MISSING = fileURLToPath(new URL("../../src/lib/html-data/missing.generated.json", import.meta.url));

function generated() {
  const header = headerOf({
    command: "gen:mirror",
    source: "intellij-svelte's html-attributes.json"
  });
  return `${header}export const HTML_ATTRIBUTES = ${withHyphens(readFileSync(SOURCE, "utf8").trim())} as const;\n`;
}

/** The mirror of the data: what to write, from where. */
export const htmlDataRow = {
  name: "html-data",
  source: SOURCE,
  outputs: () =>
    new Map([
      [TARGET, generated()],
      [MISSING, customDataText(missingHtml())]
    ])
};
