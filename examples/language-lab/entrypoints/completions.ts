import type { ExtensionContext } from "vscode";
import { defineExtension } from "vscode-svelte/entrypoint";

import { registerCompletions } from "@/utils/providers/completions.ts";

export default defineExtension({
  activate({ subscriptions }: ExtensionContext) {
    subscriptions.push(registerCompletions());
  }
});
