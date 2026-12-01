// The identifiers package.json contributes, which the host modules name through these constants only

/** The commands of `contributes.commands`. */
export const COMMAND = {
  TOGGLE: "bookmarkTree.toggle",
  REMOVE: "bookmarkTree.remove",
  CLEAR: "bookmarkTree.clear"
} as const;

/** The tree view of `contributes.views`. */
export const BOOKMARKS_VIEW = "bookmarkTree.bookmarks";

/** The section of `contributes.configuration`. */
export const SECTION = "bookmarkTree";

/** The settings of the section. */
export const SETTING = {
  GROUP_BY_FILE: "groupByFile",
  SORT_ORDER: "sortOrder",
  HIGHLIGHT_LINES: "highlightLines"
} as const;
