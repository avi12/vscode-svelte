import { ColorThemeKind, Disposable, StatusBarAlignment, window } from "vscode";
import type { ColorTheme } from "vscode";

import { THEME_KIND_ITEM } from "./ids.ts";

/** What the status bar calls each kind of color theme. */
const KIND_LABEL = {
  [ColorThemeKind.Light]: "Light",
  [ColorThemeKind.Dark]: "Dark",
  [ColorThemeKind.HighContrast]: "High Contrast Dark",
  [ColorThemeKind.HighContrastLight]: "High Contrast Light"
} satisfies Record<ColorThemeKind, string>;

/** VS Code's own theme picker, which the item opens. */
const SELECT_THEME_COMMAND = "workbench.action.selectTheme";

/** A status bar item showing the kind of the active color theme, kept current as the theme changes. */
export function createThemeKindStatus() {
  const item = window.createStatusBarItem(THEME_KIND_ITEM, StatusBarAlignment.Right, 100);
  item.name = "Color Theme Kind";
  item.tooltip = "Select a color theme";
  item.command = SELECT_THEME_COMMAND;

  function show({ kind }: ColorTheme) {
    item.text = `$(symbol-color) ${KIND_LABEL[kind]}`;
  }

  show(window.activeColorTheme);
  item.show();
  return Disposable.from(item, window.onDidChangeActiveColorTheme(show));
}
