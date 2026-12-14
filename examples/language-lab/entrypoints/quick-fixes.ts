import type { ExtensionContext } from "vscode";
import { defineBackground } from "vscode-svelte/entrypoints";

import { registerQuickFixes } from "@/utils/providers/quick-fixes.ts";

export default defineBackground({
  main({ subscriptions }: ExtensionContext) {
    subscriptions.push(registerQuickFixes());
  }
});
