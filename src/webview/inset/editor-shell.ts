// What an inset's page needs to know of its editor's settings
import { workspace } from "vscode";
import type { TextEditor } from "vscode";

import type { InsetShell } from "#webview/shell/inset-shell.ts";

/** VS Code's own defaults. */
const DEFAULTS = {
  FONT_SIZE: 14,
  MINIMAP_MAX_COLUMN: 120,
  MINIMAP_SCALE: 1
} as const;

/** How wide a monospace character is for its font size. */
const CHARACTER_ASPECT = 0.55;

/** What the shell of an inset in this editor says. */
export function editorShell({ document }: TextEditor) {
  const config = workspace.getConfiguration("editor", document.uri);
  const hasMinimapRight = config.get("minimap.enabled", true) && config.get("minimap.side", "right") === "right";
  const shell: InsetShell = {
    characterWidth: config.get("fontSize", DEFAULTS.FONT_SIZE) * CHARACTER_ASPECT,
    ...(hasMinimapRight && {
      minimap: {
        maxColumn: config.get("minimap.maxColumn", DEFAULTS.MINIMAP_MAX_COLUMN),
        scale: config.get("minimap.scale", DEFAULTS.MINIMAP_SCALE)
      }
    })
  };
  return shell;
}
