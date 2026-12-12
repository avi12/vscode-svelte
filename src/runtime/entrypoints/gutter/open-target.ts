// Opens where a marker's click leads: one place straight away, several through a pick
import type * as vscodeTypes from "vscode";
import type { TextDocument } from "vscode";

import type { LinkTarget } from "#entrypoint/gutter/markers.ts";

const ABSOLUTE_PATH = /^(?:[A-Za-z]:[\\/]|\/)/u;

/** The file of a target: an absolute path, or one from the workspace folder of the marked document. */
function uriOf({ vscode, path, from }: { vscode: typeof vscodeTypes; path: string; from: TextDocument }) {
  if (ABSOLUTE_PATH.test(path)) {
    return vscode.Uri.file(path);
  }

  const folder = vscode.workspace.getWorkspaceFolder(from.uri)?.uri ?? vscode.Uri.joinPath(from.uri, "..");
  return vscode.Uri.joinPath(folder, path);
}

async function show({ vscode, target, from }: { vscode: typeof vscodeTypes; target: LinkTarget; from: TextDocument }) {
  const document = await vscode.workspace.openTextDocument(
    uriOf({
      vscode,
      path: target.path,
      from
    })
  );
  const start = document.positionAt(target.start ?? 0);
  const end = document.positionAt(target.end ?? target.start ?? 0);
  await vscode.window.showTextDocument(document, { selection: new vscode.Range(start, end) });
}

/** Opens a target, or asks which of several. */
export async function openTargets({
  vscode,
  targets,
  from
}: {
  vscode: typeof vscodeTypes;
  targets: readonly LinkTarget[];
  from: TextDocument;
}) {
  const [only, ...others] = targets;
  if (only && others.length === 0) {
    await show({
      vscode,
      target: only,
      from
    });
    return;
  }

  const picked = await vscode.window.showQuickPick(
    targets.map(target => ({
      label: target.path,
      target
    })),
    { placeHolder: "Go to" }
  );
  if (picked) {
    await show({
      vscode,
      target: picked.target,
      from
    });
  }
}
