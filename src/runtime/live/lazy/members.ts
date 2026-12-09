// The members of `vscode`'s namespaces that `live/kept/` and `live/extensions/own.cjs` answer in place of VS Code's, by
// name. The live API serves them as getters that load their module when one is read, since the names are not known
// without building it; a test holds this table to what those modules really export.

import { DEFINED_BOX } from "#runtime/live/kept/opened/defined-box.ts";

export const KEPT_MEMBERS: Readonly<Record<string, readonly PropertyKey[]>> = {
  window: [
    "showQuickPick",
    "showInputBox",
    "showInformationMessage",
    "showWarningMessage",
    "showErrorMessage",
    "showOpenDialog",
    "showSaveDialog",
    "showWorkspaceFolderPick",
    "createWebviewPanel",
    "registerWebviewPanelSerializer",
    "createTreeView",
    "registerTreeDataProvider",
    "setStatusBarMessage",
    "createOutputChannel",
    "createTerminal",
    "createStatusBarItem",
    "createTextEditorDecorationType",
    "createQuickPick",
    "createInputBox",
    DEFINED_BOX
  ],
  commands: ["registerCommand"],
  tests: ["createTestController"],
  comments: ["createCommentController"],
  scm: ["createSourceControl"],
  notebooks: ["createNotebookController"],
  languages: ["createDiagnosticCollection", "createLanguageStatusItem"]
};

/** What `vscode.extensions` is answered with by `createExtensionLookups`. */
export const EXTENSION_MEMBERS = ["getExtension", "all"];
