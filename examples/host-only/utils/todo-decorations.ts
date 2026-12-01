import { Disposable, OverviewRulerLane, Range, ThemeColor, window, workspace } from "vscode";
import type { TextEditor } from "vscode";

import { COLOR } from "./ids.ts";
import { findTodos } from "./todos.ts";

function todoRangesOf({ document }: TextEditor) {
  return findTodos(document.getText()).map(
    ({ start, end }) => new Range(document.positionAt(start), document.positionAt(end))
  );
}

/**
 * Highlights the TODOs of every visible editor. It draws them right away: a host swap disposes the previous
 * decoration type with its highlights, and the new code redraws them at once instead of on the next edit.
 */
export function createTodoDecorations() {
  const color = new ThemeColor(COLOR.TODO_FOREGROUND);
  const type = window.createTextEditorDecorationType({
    color,
    fontWeight: "bold",
    overviewRulerColor: color,
    overviewRulerLane: OverviewRulerLane.Right
  });

  function draw(editor: TextEditor) {
    editor.setDecorations(type, todoRangesOf(editor));
  }

  function drawVisible() {
    for (const editor of window.visibleTextEditors) {
      draw(editor);
    }
  }

  drawVisible();
  return Disposable.from(
    type,
    window.onDidChangeVisibleTextEditors(drawVisible),
    workspace.onDidChangeTextDocument(({ document }) => {
      for (const editor of window.visibleTextEditors) {
        if (editor.document !== document) {
          continue;
        }

        draw(editor);
      }
    })
  );
}
