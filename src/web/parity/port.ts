// What the parity layer needs of the page's bridge to the host: a call by member path, and a subscription by event path

/**
 * A page's way to the host's `vscode` members. Paths are the API's own (`env.clipboard.readText`). Values cross as
 * structured clones: a `Uri` as its string, bytes as `Uint8Array`. A rejection is an `Error` whose `name` is the
 * host error's code (`FileNotFound` for a `FileSystemError`).
 */
export interface ParityPort {
  call(member: string, args: readonly unknown[]): Promise<unknown>;
  /** Listens to an event member; returns what stops it. */
  subscribe(member: string, listener: (value: unknown) => void): () => void;
}

/** Every `vscode` member the layer calls, the one list the host's allow-list is checked against. */
export const ParityMember = {
  CLIPBOARD_READ: "env.clipboard.readText",
  CLIPBOARD_WRITE: "env.clipboard.writeText",
  OPEN_EXTERNAL: "env.openExternal",
  LANGUAGE: "env.language",
  SHOW_OPEN_DIALOG: "window.showOpenDialog",
  SHOW_SAVE_DIALOG: "window.showSaveDialog",
  SHOW_WARNING_MESSAGE: "window.showWarningMessage",
  WORKSPACE_FOLDERS: "workspace.workspaceFolders",
  FS_READ_FILE: "workspace.fs.readFile",
  FS_WRITE_FILE: "workspace.fs.writeFile",
  FS_STAT: "workspace.fs.stat",
  FS_READ_DIRECTORY: "workspace.fs.readDirectory",
  FS_CREATE_DIRECTORY: "workspace.fs.createDirectory",
  FS_DELETE: "workspace.fs.delete",
  COLOR_THEME: "window.activeColorTheme",
  COLOR_THEME_CHANGED: "window.onDidChangeActiveColorTheme",
  WINDOW_STATE: "window.state",
  WINDOW_STATE_CHANGED: "window.onDidChangeWindowState",
  /** Not a `vscode` member: the host's own `fetch`, for a request the page's CORS blocks. */
  FETCH: "fetch"
} as const;

/** One of `ParityMember`'s values. */
export type ParityMember = (typeof ParityMember)[keyof typeof ParityMember];

/** VS Code's `ColorThemeKind` values. */
export const ThemeKind = {
  LIGHT: 1,
  DARK: 2,
  HIGH_CONTRAST: 3,
  HIGH_CONTRAST_LIGHT: 4
} as const;

/** VS Code's `FileType` bits. */
export const FileTypeBit = {
  FILE: 1,
  DIRECTORY: 2
} as const;
