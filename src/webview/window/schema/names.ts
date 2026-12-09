// The closed sets both ends of the window bridge name things by

/** Every call a page can make, named after VS Code's API; the closed set an allowance picks from. */
export const WINDOW_METHOD = {
  SHOW_QUICK_PICK: "window.showQuickPick",
  SHOW_INPUT_BOX: "window.showInputBox",
  SHOW_INFORMATION_MESSAGE: "window.showInformationMessage",
  SHOW_WARNING_MESSAGE: "window.showWarningMessage",
  SHOW_ERROR_MESSAGE: "window.showErrorMessage",
  SHOW_OPEN_DIALOG: "window.showOpenDialog",
  SHOW_SAVE_DIALOG: "window.showSaveDialog",
  WITH_PROGRESS: "window.withProgress",
  ACTIVE_TEXT_EDITOR: "window.activeTextEditor",
  SHOW_TEXT_DOCUMENT: "window.showTextDocument",
  SHOW_WORKSPACE_FOLDER_PICK: "window.showWorkspaceFolderPick",
  ACTIVE_COLOR_THEME: "window.activeColorTheme",
  GET_CONFIGURATION: "workspace.getConfiguration",
  UPDATE_CONFIGURATION: "workspace.getConfiguration.update",
  READ_FILE: "workspace.fs.readFile",
  READ_DIRECTORY: "workspace.fs.readDirectory",
  STAT: "workspace.fs.stat",
  WRITE_FILE: "workspace.fs.writeFile",
  CREATE_DIRECTORY: "workspace.fs.createDirectory",
  DELETE: "workspace.fs.delete",
  RENAME: "workspace.fs.rename",
  COPY: "workspace.fs.copy",
  FETCH: "fetch",
  LANGUAGE: "env.language",
  APP_NAME: "env.appName",
  UI_KIND: "env.uiKind",
  READ_CLIPBOARD: "env.clipboard.readText",
  WRITE_CLIPBOARD: "env.clipboard.writeText",
  OPEN_EXTERNAL: "env.openExternal",
  EXECUTE_COMMAND: "commands.executeCommand"
} as const;

/** One of {@link WINDOW_METHOD}'s names. */
export type WindowMethod = (typeof WINDOW_METHOD)[keyof typeof WINDOW_METHOD];

/** Every event a page can subscribe to, named after VS Code's API. */
export const WINDOW_EVENT = {
  CHANGE_CONFIGURATION: "workspace.onDidChangeConfiguration",
  CHANGE_ACTIVE_TEXT_EDITOR: "window.onDidChangeActiveTextEditor",
  CHANGE_ACTIVE_COLOR_THEME: "window.onDidChangeActiveColorTheme",
  WATCH_FILES: "workspace.createFileSystemWatcher"
} as const;

/** One of {@link WINDOW_EVENT}'s names. */
export type WindowEvent = (typeof WINDOW_EVENT)[keyof typeof WINDOW_EVENT];

/** Where `withProgress` shows, with the values of VS Code's `ProgressLocation`. */
export const ProgressLocation = {
  SourceControl: 1,
  Window: 10,
  Notification: 15
} as const;

/** The kind of a quick pick item, with the values of VS Code's `QuickPickItemKind`. */
export const QuickPickItemKind = {
  Separator: -1,
  Default: 0
} as const;

/** What a directory entry is, with the values of VS Code's `FileType`; a link adds `SymbolicLink` to its target's. */
export const FileType = {
  Unknown: 0,
  File: 1,
  Directory: 2,
  SymbolicLink: 64
} as const;

/** The kind of a color theme, with the values of VS Code's `ColorThemeKind`. */
export const ColorThemeKind = {
  Light: 1,
  Dark: 2,
  HighContrast: 3,
  HighContrastLight: 4
} as const;

/** Where VS Code runs, with the values of VS Code's `UIKind`. */
export const UIKind = {
  Desktop: 1,
  Web: 2
} as const;

/** Which settings an update writes, with the values of VS Code's `ConfigurationTarget`. */
export const ConfigurationTarget = {
  Global: 1,
  Workspace: 2,
  WorkspaceFolder: 3
} as const;

/** What happened to a watched file, with the values of VS Code's `FileChangeType`. */
export const FileChangeType = {
  Changed: 1,
  Created: 2,
  Deleted: 3
} as const;
