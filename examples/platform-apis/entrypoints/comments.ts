import type { ExtensionContext } from "vscode";
import { defineExtension } from "vscode-svelte/entrypoint";

import { createNotes } from "@/utils/review/comments.ts";

export default defineExtension({
  activate({ workspaceState, subscriptions }: ExtensionContext) {
    subscriptions.push(createNotes(workspaceState));
  }
});
