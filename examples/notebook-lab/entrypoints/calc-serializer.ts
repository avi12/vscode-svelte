import { NotebookCellData, NotebookCellKind, NotebookData } from "vscode";
import { defineNotebookSerializer } from "vscode-svelte/entrypoints";

import { formatCalc, parseCalc } from "@/utils/calc.ts";
import { NOTEBOOK_TYPE } from "@/utils/ids.ts";

// `notebook` is the `contributes.notebooks` entry: `build` and `dev` write it into package.json
export default defineNotebookSerializer({
  notebookType: NOTEBOOK_TYPE,
  notebook: {
    displayName: "Calc Notebook",
    selector: [{ filenamePattern: "*.calc" }]
  },
  createSerializer: () => ({
    deserializeNotebook: bytes =>
      new NotebookData(
        parseCalc(new TextDecoder().decode(bytes)).map(
          line => new NotebookCellData(NotebookCellKind.Code, line, "plaintext")
        )
      ),
    serializeNotebook: data => new TextEncoder().encode(formatCalc(data.cells.map(cell => cell.value)))
  })
});
