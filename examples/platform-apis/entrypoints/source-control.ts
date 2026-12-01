import type { ExtensionContext } from "vscode";
import { defineExtension } from "vscode-svelte/entrypoint";

import { createSnapshotControl } from "@/utils/review/source-control.ts";

export default defineExtension({
  activate({ workspaceState, subscriptions }: ExtensionContext) {
    subscriptions.push(createSnapshotControl(workspaceState));
  }
});
