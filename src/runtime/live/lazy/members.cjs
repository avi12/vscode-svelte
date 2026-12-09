// @ts-check
// The members of `vscode`'s namespaces that `live/kept/` and `live/extensions/own.cjs` answer in place of VS Code's, by
// name. The live API serves them as getters that load their module when one is read, since the names are not known
// without building it; a test holds this table to what those modules really export.
"use strict";
const { DEFINED_BOX } = require("../kept/opened/defined-box.cjs");

/** @type {Readonly<Record<string, readonly PropertyKey[]>>} */
const KEPT_MEMBERS = {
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
const EXTENSION_MEMBERS = ["getExtension", "all"];

module.exports = {
  KEPT_MEMBERS,
  EXTENSION_MEMBERS
};
