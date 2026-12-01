import path from "node:path";

import { Range, workspace, WorkspaceEdit } from "vscode";
import type { TextDocument } from "vscode";

import { MESSAGE } from "@/utils/messages.ts";
import { isPaletteFile } from "@/utils/protocol.ts";
import type { Colors, HostMessage } from "@/utils/protocol.ts";

function readColors(document: TextDocument) {
  try {
    const content: unknown = JSON.parse(document.getText());
    return isPaletteFile(content) ? content.colors : null;
  } catch {
    // Half-typed JSON in a text editor beside the page
    return null;
  }
}

/** What a page shows for `document`, the one source of the palette both pages display. */
export function paletteState(document: TextDocument | undefined) {
  return {
    type: MESSAGE.STATE,
    title: document === undefined ? "" : path.basename(document.uri.fsPath),
    colors: document === undefined ? null : readColors(document)
  } satisfies HostMessage;
}

/** Replaces the document's palette; VS Code then owns undo, redo, dirtiness and saving. */
export function writeColors({ document, colors }: { document: TextDocument; colors: Colors }) {
  const edit = new WorkspaceEdit();
  const everything = document.validateRange(new Range(0, 0, document.lineCount, 0));
  edit.replace(document.uri, everything, `${JSON.stringify({ colors }, null, 2)}\n`);
  return workspace.applyEdit(edit);
}
