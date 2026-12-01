import { Range, Selection, TextEditorRevealType, window } from "vscode";

import { findTodos } from "./todos.ts";

/** Selects the first TODO after the cursor in the active editor, wrapping around to the file's first one. */
export function revealNextTodo() {
  const editor = window.activeTextEditor;
  if (editor === undefined) {
    return;
  }

  const { document } = editor;
  const todos = findTodos(document.getText());
  const [first] = todos;
  if (first === undefined) {
    void window.showInformationMessage("No TODO or FIXME in this file.");
    return;
  }

  const cursor = document.offsetAt(editor.selection.active);
  const { start, end } = todos.find(todo => todo.start > cursor) ?? first;
  const range = new Range(document.positionAt(start), document.positionAt(end));
  editor.selection = new Selection(range.start, range.end);
  editor.revealRange(range, TextEditorRevealType.InCenterIfOutsideViewport);
}
