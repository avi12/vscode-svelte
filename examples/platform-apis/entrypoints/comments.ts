import type { ExtensionContext } from "vscode";
import { defineBackground } from "vscode-svelte/entrypoints";

import { createNotes } from "@/utils/review/comments.ts";

export default defineBackground({
  main({ workspaceState, subscriptions }: ExtensionContext) {
    subscriptions.push(createNotes(workspaceState));
  }
});
