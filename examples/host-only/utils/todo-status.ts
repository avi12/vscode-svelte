import { Disposable, StatusBarAlignment, window, workspace } from "vscode";

import settings from "@/entrypoints/settings.ts";

import { COMMAND, TODO_COUNT_ITEM } from "./ids.ts";
import { findTodos } from "./todos.ts";

/** A status bar item counting the active editor's TODOs; selecting it goes to the next one. */
export function createTodoStatus() {
  const item = window.createStatusBarItem(TODO_COUNT_ITEM, StatusBarAlignment.Left, 0);
  item.name = "TODO Count";
  item.tooltip = "Go to the next TODO";
  item.command = COMMAND.NEXT_TODO;

  function update() {
    const editor = window.activeTextEditor;
    const { isStatusShown } = settings.read(workspace.getConfiguration(settings.section));
    if (editor === undefined || !isStatusShown) {
      item.hide();
      return;
    }

    const count = findTodos(editor.document.getText()).length;
    item.text = `$(checklist) ${count} ${count === 1 ? "TODO" : "TODOs"}`;
    item.show();
  }

  update();
  return Disposable.from(
    item,
    window.onDidChangeActiveTextEditor(update),
    workspace.onDidChangeConfiguration(update),
    workspace.onDidChangeTextDocument(({ document }) => {
      if (document !== window.activeTextEditor?.document) {
        return;
      }

      update();
    })
  );
}
