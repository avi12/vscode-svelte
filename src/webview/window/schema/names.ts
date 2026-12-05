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
  GET_CONFIGURATION: "workspace.getConfiguration",
  READ_FILE: "workspace.fs.readFile",
  READ_DIRECTORY: "workspace.fs.readDirectory",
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
  CHANGE_ACTIVE_COLOR_THEME: "window.onDidChangeActiveColorTheme"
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
