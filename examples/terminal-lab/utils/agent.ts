import { workspace } from "vscode";
import { createTerminal, notify, selectionReference, Severity } from "vscode-svelte/native";

import settings from "@/entrypoints/settings.ts";

/** The agent terminal: the running one of the configured name, else a new one running the configured command. */
function agentTerminal() {
  const { command, args, terminalName } = settings.read(workspace.getConfiguration(settings.section));
  return createTerminal({
    name: terminalName,
    command,
    args,
    icon: "$(sparkle)",
    cwd: workspace.workspaceFolders?.[0]?.uri.fsPath
  });
}

/** Shows the agent terminal, opening it on first use. */
export function openAgent() {
  agentTerminal().show();
}

/** Types `@path#L10-20 ` into the agent's prompt without submitting it, so the user goes on writing. */
export async function sendSelection() {
  const reference = selectionReference();
  if (reference === undefined) {
    await notify({
      severity: Severity.WARNING,
      message: "Open a file and select some lines first"
    });
    return;
  }

  const agent = agentTerminal();
  agent.sendText(`${reference} `, {
    shouldExecute: false,
    isBracketedPaste: true
  });
  agent.show();
}
