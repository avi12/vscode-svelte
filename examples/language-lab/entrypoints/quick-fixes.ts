import type { ExtensionContext } from "vscode";
import { defineExtension } from "vscode-svelte/entrypoint";

import { registerQuickFixes } from "@/utils/providers/quick-fixes.ts";

export default defineExtension({
  activate({ subscriptions }: ExtensionContext) {
    subscriptions.push(registerQuickFixes());
  }
});
