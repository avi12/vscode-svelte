import { defineCustomReadonlyEditorProvider } from "vscode-svelte/entrypoints";

import { createCsvStats } from "@/utils/csv-stats.ts";
import { CSV_VIEWER } from "@/utils/ids.ts";

// `editor` is the `contributes.customEditors` entry; `option` offers it under "Reopen Editor With..."
export default defineCustomReadonlyEditorProvider({
  viewType: CSV_VIEWER,
  editor: {
    displayName: "CSV Size",
    selector: [{ filenamePattern: "*.csv" }],
    priority: "option"
  },
  createProvider: createCsvStats
});
