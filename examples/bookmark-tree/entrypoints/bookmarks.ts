import { commands, window } from "vscode";
import type { ExtensionContext } from "vscode";
import { defineBackground } from "vscode-svelte/entrypoints";

import { createBookmarkTree } from "@/utils/bookmark-tree.ts";
import { createBookmarks } from "@/utils/bookmarks.ts";
import type { Bookmark, Bookmarks } from "@/utils/bookmarks.ts";
import { createHighlights } from "@/utils/highlights.ts";
import { COMMAND } from "@/utils/ids.ts";

function toggleCurrentLine(bookmarks: Bookmarks) {
  const editor = window.activeTextEditor;
  if (editor === undefined) {
    void window.showInformationMessage("Open a file to bookmark a line.");
    return;
  }

  const { document, selection } = editor;
  const { line } = selection.active;
  bookmarks.toggle({
    uri: document.uri.toString(),
    line,
    text: document.lineAt(line).text
  });
}

function activate({ workspaceState, subscriptions }: ExtensionContext) {
  const bookmarks = createBookmarks(workspaceState);
  subscriptions.push(
    bookmarks,
    createBookmarkTree(bookmarks),
    createHighlights(bookmarks),
    commands.registerCommand(COMMAND.TOGGLE, () => toggleCurrentLine(bookmarks)),
    // The item's context menu passes the tree node
    commands.registerCommand(COMMAND.REMOVE, (bookmark: Bookmark) => bookmarks.remove(bookmark)),
    commands.registerCommand(COMMAND.CLEAR, bookmarks.clear)
  );
}

export default defineBackground({ main: activate });
