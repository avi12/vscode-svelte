import { commands, window } from "vscode";
import type { ExtensionContext } from "vscode";
import { defineBackground } from "vscode-svelte/entrypoints";

import { createControlsView } from "@/utils/controls-view.ts";
import { COMMAND, CONTROLS_VIEW } from "@/utils/ids.ts";

function activate({ subscriptions, extensionUri }: ExtensionContext) {
  subscriptions.push(
    window.registerWebviewViewProvider(CONTROLS_VIEW, createControlsView(extensionUri)),
    commands.registerCommand(COMMAND.GREET, (name: unknown) => `Hello, ${String(name)}`)
  );
}

export default defineBackground({ main: activate });
