import { workspace } from "vscode";
import type { CustomDocument, CustomReadonlyEditorProvider, Uri, WebviewPanel } from "vscode";

/** A page without scripts that says how big a CSV file is. */
function html({ rows, columns }: { rows: number; columns: number }) {
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'">
<h1>${rows} rows, ${columns} columns</h1>`;
}

/** Shows the size of a CSV file, which it never edits. */
export function createCsvStats() {
  return {
    openCustomDocument: (uri: Uri) => ({
      uri,
      dispose() {}
    }),
    async resolveCustomEditor({ uri }: CustomDocument, { webview }: WebviewPanel) {
      const text = new TextDecoder().decode(await workspace.fs.readFile(uri));
      const [header = "", ...rows] = text.trim().split("\n");
      webview.html = html({
        rows: rows.length,
        columns: header.split(",").length
      });
    }
  } satisfies CustomReadonlyEditorProvider;
}
