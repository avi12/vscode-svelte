import type { ExtensionContext } from "vscode";
import { defineBackground } from "vscode-svelte/entrypoints";

import { createCheckTests } from "@/utils/run/tests.ts";

export default defineBackground({
  main({ subscriptions }: ExtensionContext) {
    subscriptions.push(createCheckTests());
  }
});
