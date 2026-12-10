// What a page learns of the editors, and what it may open in them
import * as vscode from "vscode";
import type { TextEditor } from "vscode";
import type * as z from "zod/mini";

import type { showTextDocumentSchema, TextEditor as Snapshot } from "#webview/window/schema/workspace.ts";

import { locateFile } from "./files/files.ts";
import { withoutUndefined } from "./values.ts";

/** The editor as data, which is all that crosses to a page. */
export function editorSnapshot(editor: TextEditor | undefined) {
  if (editor === undefined) {
    return undefined;
  }

  const { document, selection } = editor;
  const { start, end } = selection;
  return {
    uri: document.uri.toString(),
    languageId: document.languageId,
    selection: {
      start: {
        line: start.line,
        character: start.character
      },
      end: {
        line: end.line,
        character: end.character
      }
    },
    selectedText: document.getText(selection)
  } satisfies Snapshot;
}

/** Opens a workspace file in an editor. */
export async function showTextDocument({ selection, preview, ...target }: z.infer<typeof showTextDocumentSchema>) {
  const { uri } = await locateFile(target);
  const range =
    selection &&
    new vscode.Range(selection.start.line, selection.start.character, selection.end.line, selection.end.character);
  await vscode.window.showTextDocument(
    uri,
    withoutUndefined({
      selection: range,
      preview
    })
  );
}
