import type { Event, TextEditor, Webview } from "vscode";

/** A webview that takes up lines of an editor; the proposed API's `WebviewEditorInset`. */
export interface PageInset {
  readonly editor: TextEditor;
  /** The zero-based line the inset is below, as VS Code counts it; -1 is above the first. */
  readonly line: number;
  readonly height: number;
  readonly webview: Webview;
  readonly onDidDispose: Event<void>;
  dispose(): void;
}

/** A {@link PageInset} that stays the same object while it moves; `webview` and `line` give the current ones. */
export interface LivePageInset<Change> extends PageInset {
  /**
   * Puts the page by other lines, or gives it another height. The new page starts with what the old one kept with
   * `setState`, and the old one stays until it runs.
   */
  update(change: Change): Promise<void>;
}
