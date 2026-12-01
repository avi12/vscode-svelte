import type { ExtensionContext } from "vscode";
import { defineExtension } from "vscode-svelte/entrypoint";

import { createToken } from "@/utils/token.ts";

export default defineExtension({
  activate({ secrets, subscriptions }: ExtensionContext) {
    subscriptions.push(createToken(secrets));
  }
});
