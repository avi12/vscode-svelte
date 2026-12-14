import type { ExtensionContext } from "vscode";
import { defineBackground } from "vscode-svelte/entrypoints";

import { registerCompletions } from "@/utils/providers/completions.ts";

export default defineBackground({
  main({ subscriptions }: ExtensionContext) {
    subscriptions.push(registerCompletions());
  }
});
