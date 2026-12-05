/** The ids the fixture contributes and the cases ask for. */
export const FIXTURE = {
  PUBLISHER: "matrix",
  NAME: "hot-fixture",
  ID: "matrix.hot-fixture",
  THEME_NAME: "hot-theme-fixture",
  THEME_ID: "matrix.hot-theme-fixture",
  LANGUAGE: "hotlang",
  CONTAINER: "hotBox",
  PAGE_VIEW: "hot.page",
  TREE_VIEW: "hot.tree",
  EDITOR_VIEW: "hot.editor",
  PANEL_VIEW: "hot.panel",
  NOTEBOOK: "hot-notebook",
  RENDERER: "hot-renderer",
  COLOR: "hot.accent",
  VERSION: "0.0.1"
} as const;

/** The commands the fixture registers. */
export const COMMAND = {
  HELLO: "hot.hello",
  ADDED: "hot.added",
  TERMINAL: "hot.terminal",
  PANEL: "hot.panel.open",
  REQUEST: "hot.request",
  SERVER: "hot.server",
  WORKER: "hot.worker"
} as const;
