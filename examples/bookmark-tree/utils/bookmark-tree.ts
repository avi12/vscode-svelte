import { Disposable, EventEmitter, Range, ThemeIcon, TreeItem, TreeItemCollapsibleState, Uri, window } from "vscode";
import type { TreeDataProvider } from "vscode";

import type { Bookmark, Bookmarks } from "./bookmarks.ts";
import { BOOKMARKS_VIEW } from "./ids.ts";
import { onSettingsChange, readSettings } from "./settings.ts";

/** The `viewItem` of a bookmark, which the item's context menu matches. */
const BOOKMARK_CONTEXT = "bookmark";

/** A file's row, with its bookmarks under it. */
interface FileNode {
  readonly uri: string;
  readonly bookmarks: readonly Bookmark[];
}

/** A row of the tree. */
type BookmarkNode = FileNode | Bookmark;

function sorted(bookmarks: readonly Bookmark[]) {
  return readSettings().isNewestFirst
    ? bookmarks.toReversed()
    : bookmarks.toSorted((first, second) => first.uri.localeCompare(second.uri) || first.line - second.line);
}

function rootNodes(bookmarks: readonly Bookmark[]) {
  if (!readSettings().isGroupedByFile) {
    return sorted(bookmarks);
  }

  const files = Map.groupBy(sorted(bookmarks), bookmark => bookmark.uri);
  return Array.from(files, ([uri, ofFile]) => ({
    uri,
    bookmarks: ofFile
  }));
}

function itemOf(node: BookmarkNode) {
  const resource = Uri.parse(node.uri);
  if ("bookmarks" in node) {
    const file = new TreeItem(resource, TreeItemCollapsibleState.Expanded);
    // A stable id keeps the row's expansion across refreshes
    file.id = node.uri;
    file.description = `${node.bookmarks.length}`;
    return file;
  }

  const item = new TreeItem(node.text.trim() || "(empty line)");
  item.id = `${node.uri}:${node.line}`;
  item.contextValue = BOOKMARK_CONTEXT;
  item.iconPath = new ThemeIcon("bookmark");
  const line = `line ${node.line + 1}`;
  item.description = readSettings().isGroupedByFile ? line : `${resource.path.split("/").at(-1)}, ${line}`;
  item.command = {
    command: "vscode.open",
    title: "Open Bookmark",
    arguments: [resource, { selection: new Range(node.line, 0, node.line, 0) }]
  };
  return item;
}

/** The bookmarks view, redrawn after every change to the bookmarks or the settings. */
export function createBookmarkTree(bookmarks: Bookmarks) {
  const changed = new EventEmitter<void>();
  const provider = {
    onDidChangeTreeData: changed.event,
    getTreeItem: itemOf,
    getChildren(node?: BookmarkNode) {
      if (node === undefined) {
        return rootNodes(bookmarks.all);
      }

      return "bookmarks" in node ? [...node.bookmarks] : [];
    }
  } satisfies TreeDataProvider<BookmarkNode>;
  const view = window.createTreeView(BOOKMARKS_VIEW, { treeDataProvider: provider });

  function refresh() {
    const count = bookmarks.all.length;
    // A badge of zero shows none
    view.badge = {
      value: count,
      tooltip: `Bookmarked lines: ${count}`
    };
    changed.fire();
  }

  refresh();
  return Disposable.from(view, changed, bookmarks.onDidChange(refresh), onSettingsChange(refresh));
}
