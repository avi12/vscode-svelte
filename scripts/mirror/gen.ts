// Writes, or with `--check` verifies, every file vscode-svelte mirrors from intellij-svelte: `scripts/mirror/rows.ts` is
// the table. Run through `bun run gen:mirror`
import { runGenerator } from "#generate";

import { MIRRORS } from "./rows.ts";

for (const mirror of MIRRORS) {
  runGenerator({
    command: "gen:mirror",
    ...mirror
  });
}
