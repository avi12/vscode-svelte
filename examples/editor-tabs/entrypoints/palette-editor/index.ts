import { commands, window } from "vscode";
import type { ExtensionContext } from "vscode";
import { defineBackground } from "vscode-svelte/entrypoints";

import { createActivePalette } from "@/utils/active-palette.ts";
import { COMMAND, PALETTE_EDITOR } from "@/utils/ids.ts";
import { createPaletteEditor } from "@/utils/palette-editor.ts";
import { createPreviewPanel } from "@/utils/preview-panel.ts";

function activate({ extensionUri, workspaceState, subscriptions }: ExtensionContext) {
  const active = createActivePalette();
  const preview = createPreviewPanel({
    extensionUri,
    state: workspaceState,
    active
  });
  subscriptions.push(
    active,
    preview,
    window.registerCustomEditorProvider(
      PALETTE_EDITOR,
      createPaletteEditor({
        extensionUri,
        active
      })
    ),
    commands.registerCommand(COMMAND.OPEN_PREVIEW, preview.open)
  );
}

export default defineBackground({ main: activate });
