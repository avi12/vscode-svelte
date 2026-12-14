import type { ExtensionContext } from "vscode";
import { defineBackground } from "vscode-svelte/entrypoints";

import { registerCheckTasks } from "@/utils/run/tasks.ts";

export default defineBackground({
  main({ subscriptions }: ExtensionContext) {
    subscriptions.push(registerCheckTasks());
  }
});
