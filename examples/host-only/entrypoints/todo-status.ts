import type { ExtensionContext } from "vscode";
import { defineBackground } from "vscode-svelte/entrypoints";

import { createTodoStatus } from "@/utils/todo-status.ts";

export default defineBackground({
  main({ subscriptions }: ExtensionContext) {
    subscriptions.push(createTodoStatus());
  }
});
