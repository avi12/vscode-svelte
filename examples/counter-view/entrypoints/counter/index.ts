import { commands, window } from "vscode";
import type { ExtensionContext } from "vscode";
import { defineBackground } from "vscode-svelte/entrypoints";

import { createCounterView } from "@/utils/counter-view.ts";
import { createCounter } from "@/utils/counter.ts";
import { COMMAND, COUNTER_VIEW } from "@/utils/ids.ts";

function activate(context: ExtensionContext) {
  const counter = createCounter(context.workspaceState);
  context.subscriptions.push(
    counter,
    window.registerWebviewViewProvider(
      COUNTER_VIEW,
      createCounterView({
        extensionUri: context.extensionUri,
        counter
      })
    ),
    commands.registerCommand(COMMAND.INCREMENT, () => counter.add(1)),
    commands.registerCommand(COMMAND.RESET, () => counter.reset())
  );
}

export default defineBackground({ main: activate });
