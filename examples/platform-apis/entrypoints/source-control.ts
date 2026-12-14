import type { ExtensionContext } from "vscode";
import { defineBackground } from "vscode-svelte/entrypoints";

import { createSnapshotControl } from "@/utils/review/source-control.ts";

export default defineBackground({
  main({ workspaceState, subscriptions }: ExtensionContext) {
    subscriptions.push(createSnapshotControl(workspaceState));
  }
});
