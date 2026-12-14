// Web extension host only (vscode.dev, `bun run dev --web`)
import { env } from "vscode";
import { defineBackground } from "vscode-svelte/entrypoints";

import { createHostItem } from "@/utils/host-item.ts";

export default defineBackground({
  main({ subscriptions }) {
    subscriptions.push(createHostItem(`Web: ${env.appHost}`));
  }
});
