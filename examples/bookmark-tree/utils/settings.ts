import { workspace } from "vscode";

import { SECTION, SETTING } from "./ids.ts";

/** The `sortOrder` value that puts the newest bookmark first; the other one follows files and lines. */
const NEWEST_FIRST = "newestFirst";

/** The settings as they are now. VS Code answers an unset one with the default package.json contributes. */
export function readSettings() {
  const configuration = workspace.getConfiguration(SECTION);
  return {
    isGroupedByFile: configuration.get<boolean>(SETTING.GROUP_BY_FILE) === true,
    isNewestFirst: configuration.get<string>(SETTING.SORT_ORDER) === NEWEST_FIRST,
    isHighlighting: configuration.get<boolean>(SETTING.HIGHLIGHT_LINES) === true
  };
}

/** Calls `listener` after each change to any of the extension's settings. */
export function onSettingsChange(listener: () => void) {
  return workspace.onDidChangeConfiguration(change => {
    if (!change.affectsConfiguration(SECTION)) {
      return;
    }

    listener();
  });
}
