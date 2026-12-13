// Writes `src/runtime/shared/html-data/attributes.generated.ts` from intellij-svelte's `html-attributes.json`, the one
// home of the descriptions and links of HTML attributes and their values. VS Code's own HTML data already lists every
// attribute and value of it (checked when this was written), so there is no `html.customData` to ship, only the links
// and sentences for the popups. `--check` fails when the copy differs; without the checkout beside this one it says so
// and passes. Run through `bun run gen:html-data`
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { headerOf, runGenerator, withHyphens } from "#generate";

const SOURCE = fileURLToPath(
  new URL("../../../intellij-svelte/host/src/main/resources/intellij-svelte/html-attributes.json", import.meta.url)
);
const TARGET = fileURLToPath(new URL("../../src/runtime/shared/html-data/attributes.generated.ts", import.meta.url));

runGenerator({
  name: "html-data",
  source: SOURCE,
  outputs: () =>
    new Map([
      [
        TARGET,
        `${headerOf({
          command: "gen:html-data",
          source: "intellij-svelte's html-attributes.json"
        })}export const HTML_ATTRIBUTES = ${withHyphens(readFileSync(SOURCE, "utf8").trim())} as const;
`
      ]
    ])
});
