import { workspace } from "vscode";
import type { TextDocument, Uri } from "vscode";

import { describeCheck, isPassing, parseCheck } from "./checks.ts";

const CHECK_EXTENSION = ".checks";

/** The files that hold checks. */
export const CHECK_FILES = `**/*${CHECK_EXTENSION}`;

export function isCheckFile({ uri }: { uri: Uri }) {
  return uri.path.endsWith(CHECK_EXTENSION);
}

/** Every check of `document`, with its zero-based line. */
export function checksOf(document: TextDocument) {
  return Array.from({ length: document.lineCount }, (_, line) => {
    const check = parseCheck(document.lineAt(line).text);
    return (
      check && {
        ...check,
        line
      }
    );
  }).filter(check => check !== undefined);
}

/** Every check of the workspace, as a report with a line each. */
export async function reportWorkspaceChecks() {
  const files = await workspace.findFiles(CHECK_FILES);
  const reports = await Promise.all(
    files.map(async uri => {
      const document = await workspace.openTextDocument(uri);
      const name = workspace.asRelativePath(uri);
      return checksOf(document).map(check => ({
        isPassing: isPassing(check),
        text: `${name}:${check.line + 1}  ${describeCheck(check)}`
      }));
    })
  );
  const results = reports.flat();
  return {
    isPassing: results.every(result => result.isPassing),
    lines: results.length === 0 ? ["No *.checks files in this workspace."] : results.map(result => result.text)
  };
}
