import type { ExtensionContext } from "vscode";
import { defineExtension } from "vscode-svelte/entrypoint";

import { registerCheckTerminal } from "@/utils/run/terminal.ts";

export default defineExtension({
  activate({ subscriptions }: ExtensionContext) {
    subscriptions.push(registerCheckTerminal());
  }
});
