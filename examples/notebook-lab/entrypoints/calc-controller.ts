import { NotebookCellOutput, NotebookCellOutputItem } from "vscode";
import { defineNotebookController } from "vscode-svelte/entrypoints";

import { evaluate } from "@/utils/calc.ts";
import { CONTROLLER_ID, NOTEBOOK_TYPE } from "@/utils/ids.ts";

export default defineNotebookController({
  id: CONTROLLER_ID,
  notebookType: NOTEBOOK_TYPE,
  label: "Calculator",
  async handler(cells, _notebook, controller) {
    for (const cell of cells) {
      const execution = controller.createNotebookCellExecution(cell);
      execution.start(Date.now());
      const total = evaluate(cell.document.getText());
      const text = total === undefined ? "Not a sum, such as 1 + 2" : `= ${total}`;
      await execution.replaceOutput(new NotebookCellOutput([NotebookCellOutputItem.text(text)]));
      execution.end(total !== undefined, Date.now());
    }
  }
});
