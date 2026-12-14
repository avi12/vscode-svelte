import type { ExtensionContext } from "vscode";
import { defineBackground } from "vscode-svelte/entrypoints";

import { createToken } from "@/utils/token.ts";

export default defineBackground({
  main({ secrets, subscriptions }: ExtensionContext) {
    subscriptions.push(createToken(secrets));
  }
});
