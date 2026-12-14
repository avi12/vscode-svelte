import type { ExtensionContext } from "vscode";
import { defineBackground } from "vscode-svelte/entrypoints";

import { createThemeKindStatus } from "@/utils/theme-kind-status.ts";

export default defineBackground({
  main({ subscriptions }: ExtensionContext) {
    subscriptions.push(createThemeKindStatus());
  }
});
