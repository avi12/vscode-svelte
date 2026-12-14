// The members of the generated tables that the stores read; the test checks each against `allApiTables`

/** A `value` member and the `event` member that announces its change. */
export const Member = {
  ACTIVE_TEXT_EDITOR: "window.activeTextEditor",
  ACTIVE_TEXT_EDITOR_CHANGED: "window.onDidChangeActiveTextEditor",
  VISIBLE_TEXT_EDITORS: "window.visibleTextEditors",
  VISIBLE_TEXT_EDITORS_CHANGED: "window.onDidChangeVisibleTextEditors",
  ACTIVE_COLOR_THEME: "window.activeColorTheme",
  ACTIVE_COLOR_THEME_CHANGED: "window.onDidChangeActiveColorTheme",
  WORKSPACE_FOLDERS: "workspace.workspaceFolders",
  WORKSPACE_FOLDERS_CHANGED: "workspace.onDidChangeWorkspaceFolders",
  GET_CONFIGURATION: "workspace.getConfiguration",
  CONFIGURATION_CHANGED: "workspace.onDidChangeConfiguration",
  GET_DIAGNOSTICS: "languages.getDiagnostics",
  DIAGNOSTICS_CHANGED: "languages.onDidChangeDiagnostics",
  GET_SESSION: "authentication.getSession",
  SESSIONS_CHANGED: "authentication.onDidChangeSessions"
} as const;
/** A member path the stores read. */
export type Member = (typeof Member)[keyof typeof Member];
