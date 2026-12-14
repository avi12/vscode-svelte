import { defineWebviewViewProvider } from "vscode-svelte/entrypoints";

import { SWATCHES_VIEW } from "@/utils/ids.ts";
import { createSwatchesView } from "@/utils/swatches-view.ts";
import { themeFileOf } from "@/utils/theme-file.ts";

export default defineWebviewViewProvider({
  viewId: SWATCHES_VIEW,
  createProvider: ({ extensionUri, extension }) =>
    createSwatchesView({
      extensionUri,
      themeFile: themeFileOf(extension)
    })
});
