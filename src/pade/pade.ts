import { window, workspace } from "vscode";

// PADE's IDE bridge for the open workspace: the shared client (`pade-ide-bridge`) with the folder filled in.
import { findPadeSession as findSessionOfFolder } from "#vendor/pade-ide-bridge/index.js";
import type { PadeEnvironment } from "#vendor/pade-ide-bridge/index.js";

export { PadeSendStatus } from "#vendor/pade-ide-bridge/index.js";
export type { PadeSendResult, PadeSession } from "#vendor/pade-ide-bridge/index.js";

/** What `findPadeSession` looks for, and where; everything is found by default. */
export interface PadeSessionOptions {
  /** The project folder to look for; by default the workspace folder of the active editor, or the first one. */
  readonly projectRoot?: string;
  /** Where to read PADE's discovery files from; this machine's by default. For tests. */
  readonly environment?: PadeEnvironment;
}

function openFolder() {
  const activeDocument = window.activeTextEditor?.document.uri;
  const activeFolder = activeDocument === undefined ? undefined : workspace.getWorkspaceFolder(activeDocument);
  return (activeFolder ?? workspace.workspaceFolders?.at(0))?.uri.fsPath;
}

/**
 * The PADE agent session offering the open folder, when PADE (the agent workspace) opened it in this editor and still
 * runs. A message sent there lands in the agent's terminal as if typed. Look it up again before each send: PADE follows
 * the user to another session, and stops offering a closed one.
 *
 * @example
 * const session = await findPadeSession();
 * const result = await session?.send("Explain the selected function");
 */
export async function findPadeSession({ projectRoot = openFolder(), environment }: PadeSessionOptions = {}) {
  if (projectRoot === undefined) {
    return undefined;
  }

  return findSessionOfFolder({
    projectRoot,
    ...(environment === undefined ? {} : { environment })
  });
}
