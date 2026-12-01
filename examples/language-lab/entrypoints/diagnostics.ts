import type { ExtensionContext } from "vscode";
import { defineExtension } from "vscode-svelte/entrypoint";

import { createDiagnostics } from "@/utils/providers/diagnostics.ts";

export default defineExtension({
  activate({ subscriptions }: ExtensionContext) {
    subscriptions.push(createDiagnostics());
  }
});
