// Web extension host only (vscode.dev, `bun run dev --web`)
import { env } from "vscode";
import { defineExtension } from "vscode-svelte/entrypoint";

import { createHostItem } from "@/utils/host-item.ts";

export default defineExtension({
  activate({ subscriptions }) {
    subscriptions.push(createHostItem(`Web: ${env.appHost}`));
  }
});
