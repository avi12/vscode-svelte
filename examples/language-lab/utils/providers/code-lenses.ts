import { CodeLens, commands, Disposable, languages, workspace, WorkspaceEdit } from "vscode";
import type { TextDocument, Uri } from "vscode";

import { flagAt, flagsOf } from "@/utils/document-flags.ts";
import { isFlagValue, oppositeOf } from "@/utils/flags.ts";
import { LANGUAGE, TOGGLE_COMMAND } from "@/utils/ids.ts";

async function toggle({ uri, line }: { uri: Uri; line: number }) {
  const document = await workspace.openTextDocument(uri);
  const flag = flagAt({
    document,
    line
  });
  if (flag === undefined) {
    return;
  }

  const edit = new WorkspaceEdit();
  edit.replace(uri, flag.valueRange, oppositeOf(flag.value));
  await workspace.applyEdit(edit);
}

/** A "Turn on" or "Turn off" lens above every flag with a valid value. */
export function createCodeLenses() {
  return Disposable.from(
    commands.registerCommand(TOGGLE_COMMAND, toggle),
    languages.registerCodeLensProvider(LANGUAGE, {
      provideCodeLenses(document: TextDocument) {
        return flagsOf(document)
          .filter(flag => isFlagValue(flag.value))
          .map(
            ({ line, value, nameRange }) =>
              new CodeLens(nameRange, {
                command: TOGGLE_COMMAND,
                title: `Turn ${oppositeOf(value)}`,
                arguments: [
                  {
                    uri: document.uri,
                    line
                  }
                ]
              })
          );
      }
    })
  );
}
