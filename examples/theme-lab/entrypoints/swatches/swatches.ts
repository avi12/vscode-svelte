/** Workbench colors the page shows side by side. */
export interface SwatchGroup {
  readonly title: string;
  /** Workbench color ids, as `colors` in a theme file names them. */
  readonly colorIds: readonly string[];
}

export const SWATCH_GROUPS: readonly SwatchGroup[] = [
  {
    title: "Editor",
    colorIds: ["editor.background", "editor.foreground", "editorCursor.foreground", "editor.selectionBackground"]
  },
  {
    title: "Workbench",
    colorIds: ["activityBar.background", "sideBar.background", "statusBar.background", "focusBorder"]
  },
  {
    title: "Controls",
    colorIds: ["button.background", "button.foreground", "badge.background", "textLink.foreground", "errorForeground"]
  }
];

/** The variable VS Code sets in a webview for a workbench color: `editor.background` is `--vscode-editor-background`. */
export function cssVariableOf(colorId: string) {
  return `--vscode-${colorId.replaceAll(".", "-")}`;
}
