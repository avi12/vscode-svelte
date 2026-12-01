# Bookmark Tree

Line bookmarks in a tree view in the Explorer (`createTreeView` with a `TreeDataProvider`, a badge, welcome content,
title and item actions), shaped by settings that apply at once (`onDidChangeConfiguration`)
The bookmarks are kept in the workspace state; they hold their line numbers and do not follow edits

## Try it

1. Open a file, put the cursor on a line and select the bookmark button in the **Bookmarks** view
2. Bookmark lines in a second file: the badge counts them
3. In the settings, search for `bookmarkTree`: turn **Group By File** off, change **Sort Order**, turn
   **Highlight Lines** off; the tree and the editors follow without a reload
4. In `utils/bookmark-tree.ts`, change `new ThemeIcon("bookmark")` to `new ThemeIcon("star-full")` and save: the swap
   rebuilds the view with the new icon, and the bookmarks are still there

| File                     | Holds                                       |
| ------------------------ | ------------------------------------------- |
| `utils/bookmarks.ts`     | The authoritative list and its change event |
| `utils/bookmark-tree.ts` | The tree view                               |
| `utils/highlights.ts`    | The highlights of every visible editor      |
| `utils/settings.ts`      | Reading the settings and watching them      |

`../README.md` explains how to run it
