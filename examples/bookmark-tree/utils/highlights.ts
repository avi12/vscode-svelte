import { Disposable, OverviewRulerLane, Range, ThemeColor, window } from "vscode";

import type { Bookmarks } from "./bookmarks.ts";
import { onSettingsChange, readSettings } from "./settings.ts";

/** Highlights the bookmarked lines of every visible editor while the setting asks for it. */
export function createHighlights(bookmarks: Bookmarks) {
  const type = window.createTextEditorDecorationType({
    isWholeLine: true,
    backgroundColor: new ThemeColor("editor.rangeHighlightBackground"),
    overviewRulerColor: new ThemeColor("editorInfo.foreground"),
    overviewRulerLane: OverviewRulerLane.Left
  });

  function draw() {
    const shown = readSettings().isHighlighting ? bookmarks.all : [];
    for (const editor of window.visibleTextEditors) {
      const uri = editor.document.uri.toString();
      const ranges = shown.filter(bookmark => bookmark.uri === uri).map(({ line }) => new Range(line, 0, line, 0));
      editor.setDecorations(type, ranges);
    }
  }

  draw();
  return Disposable.from(
    type,
    bookmarks.onDidChange(draw),
    onSettingsChange(draw),
    window.onDidChangeVisibleTextEditors(draw)
  );
}
