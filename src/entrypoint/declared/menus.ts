// Where a command shows, declared beside it: `build` and `dev` write it into `contributes.menus`

/** The menus a command can be placed in, by their id in `contributes.menus`. */
export const Menu = {
  COMMAND_PALETTE: "commandPalette",
  COMMENTS_COMMENT_CONTEXT: "comments/comment/context",
  COMMENTS_COMMENT_TITLE: "comments/comment/title",
  COMMENTS_THREAD_CONTEXT: "comments/commentThread/context",
  COMMENTS_THREAD_TITLE: "comments/commentThread/title",
  DEBUG_CALL_STACK_CONTEXT: "debug/callstack/context",
  DEBUG_TOOLBAR: "debug/toolBar",
  DEBUG_VARIABLES_CONTEXT: "debug/variables/context",
  EDITOR_CONTEXT: "editor/context",
  EDITOR_LINE_NUMBER_CONTEXT: "editor/lineNumber/context",
  EDITOR_TITLE: "editor/title",
  EDITOR_TITLE_CONTEXT: "editor/title/context",
  EDITOR_TITLE_RUN: "editor/title/run",
  EXPLORER_CONTEXT: "explorer/context",
  EXTENSION_CONTEXT: "extension/context",
  FILE_NEW_FILE: "file/newFile",
  NOTEBOOK_CELL_TITLE: "notebook/cell/title",
  NOTEBOOK_TOOLBAR: "notebook/toolbar",
  SCM_RESOURCE_GROUP_CONTEXT: "scm/resourceGroup/context",
  SCM_RESOURCE_STATE_CONTEXT: "scm/resourceState/context",
  SCM_TITLE: "scm/title",
  TERMINAL_CONTEXT: "terminal/context",
  TERMINAL_TITLE_CONTEXT: "terminal/title/context",
  TESTING_ITEM_CONTEXT: "testing/item/context",
  TIMELINE_ITEM_CONTEXT: "timeline/item/context",
  VIEW_ITEM_CONTEXT: "view/item/context",
  VIEW_TITLE: "view/title",
  WEBVIEW_CONTEXT: "webview/context",
  /** The window's title bar beside the command center: proposed, it needs `contribTitleBar` in `enabledApiProposals`. */
  TITLE_BAR: "titleBar"
} as const;

/** Where in one menu a command shows, and when. */
export interface MenuPlacement {
  when?: string | undefined;
  /** The group, and `@<order>` within it; `navigation` puts a title-bar command in the bar as its icon. */
  group?: string | undefined;
}

/** By menu, one placement of the command or several. */
export type Menus = Partial<Record<(typeof Menu)[keyof typeof Menu], MenuPlacement | readonly MenuPlacement[]>>;

/** A path or `$(codicon)`, or a path for each theme kind. */
export type CommandIcon =
  | string
  | {
      light: string;
      dark: string;
    };
