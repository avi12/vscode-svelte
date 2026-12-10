// What an open page's components show through swaps of their importers, and through an update that fails
import { setTimeout as delay } from "node:timers/promises";

import type { Case, Context } from "./context.ts";
import { element } from "./reads.ts";
import { inPage, openPage } from "./webview.ts";

/** The nested component's text and color: both must be of its newest version. */
const BADGE = `[${element("badge")}, page.getElementById("badge") && page.defaultView.getComputedStyle(page.getElementById("badge")).color].join(" ")`;
/** Long enough for an update to reach the page, to tell that it changed nothing. */
const SETTLE_MILLISECONDS = 4000;

/** Writes the nested component whole, so each step holds whichever ran before it. */
function writeBadge({
  context,
  version,
  color,
  name
}: {
  context: Context;
  version: string;
  color: string;
  name: string;
}) {
  return context.fixture.write({
    name: "entrypoints/page/Badge.svelte",
    text: `<script lang="ts">
  import { ${name} } from "./badge.ts";
</script>

<p id="badge">${version} {${name}}</p>

<style>
  #badge {
    color: ${color};
  }
</style>
`
  });
}

function writeExport({ context, name, value }: { context: Context; name: string; value: string }) {
  return context.fixture.write({
    name: "entrypoints/page/badge.ts",
    text: `export const ${name} = "${value}";\n`
  });
}

export const pageSwapCases: Case[] = [
  {
    change: "page component after its importer",
    async run(context) {
      await openPage(context);
      await context.fixture.edit({
        name: "entrypoints/page/App.svelte",
        from: "importer-v1",
        to: "importer-v2"
      });
      await inPage({
        context,
        code: element("importer"),
        expected: "importer-v2"
      });
      await writeBadge({
        context,
        version: "badge-v2",
        color: "rgb(0, 128, 0)",
        name: "BADGE"
      });
      await inPage({
        context,
        code: BADGE,
        expected: "badge-v2 export-v1 rgb(0, 128, 0)"
      });
    }
  },
  {
    change: "page update that fails, then its fix",
    async run(context) {
      await openPage(context);
      await writeExport({
        context,
        name: "BADGE",
        value: "export-v1"
      });
      await writeBadge({
        context,
        version: "badge-v3",
        color: "rgb(0, 128, 0)",
        name: "BADGE"
      });
      await inPage({
        context,
        code: BADGE,
        expected: "badge-v3 export-v1 rgb(0, 128, 0)"
      });
      // The component still asks for the export that is gone
      await writeExport({
        context,
        name: "RENAMED",
        value: "export-v2"
      });
      await delay(SETTLE_MILLISECONDS);
      await inPage({
        context,
        code: BADGE,
        expected: "badge-v3 export-v1 rgb(0, 128, 0)"
      });
      await writeBadge({
        context,
        version: "badge-v4",
        color: "rgb(0, 0, 255)",
        name: "RENAMED"
      });
      await inPage({
        context,
        code: BADGE,
        expected: "badge-v4 export-v2 rgb(0, 0, 255)"
      });
    }
  }
];
