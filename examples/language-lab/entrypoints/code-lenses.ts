import type { ExtensionContext } from "vscode";
import { defineBackground } from "vscode-svelte/entrypoints";

import { createCodeLenses } from "@/utils/providers/code-lenses.ts";

export default defineBackground({
  main({ subscriptions }: ExtensionContext) {
    subscriptions.push(createCodeLenses());
  }
});
