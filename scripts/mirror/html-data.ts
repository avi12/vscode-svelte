// The mirror of intellij-svelte's `html-attributes.json`, the one home of the descriptions and links of HTML attributes
// and their values. VS Code's own HTML data already lists every attribute and value of it (checked when this was
// written), so there is no `html.customData` to ship, only the links and sentences for the popups
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { headerOf, withHyphens } from "#generate";

const SOURCE = fileURLToPath(
  new URL("../../../intellij-svelte/host/src/main/resources/intellij-svelte/html-attributes.json", import.meta.url)
);
const TARGET = fileURLToPath(new URL("../../src/runtime/shared/html-data/attributes.generated.ts", import.meta.url));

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
  outputs: () => new Map([[TARGET, generated()]])
};
