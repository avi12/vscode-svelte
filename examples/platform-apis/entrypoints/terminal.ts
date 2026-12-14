import type { ExtensionContext } from "vscode";
import { defineBackground } from "vscode-svelte/entrypoints";

import { registerCheckTerminal } from "@/utils/run/terminal.ts";

export default defineBackground({
  main({ subscriptions }: ExtensionContext) {
    subscriptions.push(registerCheckTerminal());
  }
});
