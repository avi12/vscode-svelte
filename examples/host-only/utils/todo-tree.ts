import { EventEmitter, Range, TreeItem, window, workspace } from "vscode";
import type { ExtensionContext, TreeDataProvider } from "vscode";

import { findTodos } from "./todos.ts";

/** One TODO of the active editor: its line and where it sits. */
interface TodoNode {
  readonly text: string;
  readonly range: Range;
}

/** The active editor's TODOs, listed in order; selecting one shows it. */
export function createTodoTree({ subscriptions }: ExtensionContext) {
  const changed = new EventEmitter<undefined>();
  function refresh() {
    changed.fire(undefined);
  }

  subscriptions.push(
    changed,
    window.onDidChangeActiveTextEditor(refresh),
    workspace.onDidChangeTextDocument(({ document }) => {
      if (document !== window.activeTextEditor?.document) {
        return;
      }

      refresh();
    })
  );

  return {
    onDidChangeTreeData: changed.event,
    getChildren() {
      const document = window.activeTextEditor?.document;
      if (document === undefined) {
        return [];
      }

      const text = document.getText();
      return findTodos(text).map(({ start, end }) => ({
        text: text.slice(start, end),
        range: new Range(document.positionAt(start), document.positionAt(end))
      }));
    },
    getTreeItem({ text, range }) {
      const item = new TreeItem(text);
      item.description = `line ${range.start.line + 1}`;
      item.command = {
        command: "editor.action.goToLocations",
        title: "Show",
        arguments: [window.activeTextEditor?.document.uri, range.start, [], "goto", ""]
      };
      return item;
    }
  } satisfies TreeDataProvider<TodoNode>;
}
