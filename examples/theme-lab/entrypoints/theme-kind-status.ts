import type { ExtensionContext } from "vscode";
import { defineExtension } from "vscode-svelte/entrypoint";

import { createThemeKindStatus } from "@/utils/theme-kind-status.ts";

export default defineExtension({
  activate({ subscriptions }: ExtensionContext) {
    subscriptions.push(createThemeKindStatus());
  }
});
