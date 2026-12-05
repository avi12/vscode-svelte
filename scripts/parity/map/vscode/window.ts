import { asIs, asIsEach, chrome, web } from "./kinds.ts";
import type { Namespaces } from "./kinds.ts";

const SYNCHRONOUS = "alert and confirm block, which the host cannot; Notification is the asynchronous standard";
const MESSAGE = {
  api: "Notification",
  why: SYNCHRONOUS
};

export const WINDOW: Namespaces = {
  window: {
    tabGroups: chrome({
      api: "tabs.query",
      why: "No web API reads the user's tabs",
      has: "web.chrome.tabs.query web.chrome.tabs.onActivated web.chrome.tabs.remove"
    }),
    state: web({
      api: "Document.hasFocus",
      why: "chrome.windows also answers focus, and is what is implemented",
      has: "web.chrome.windows.getCurrent"
    }),
    onDidChangeWindowState: web({
      api: "Document.visibilityState",
      why: "chrome.windows.onFocusChanged also fits, and is what is implemented",
      has: "web.chrome.windows.onFocusChanged"
    }),
    activeColorTheme: web({
      api: "matchMedia",
      has: "window.window.activeColorTheme"
    }),
    onDidChangeActiveColorTheme: web({
      api: "MediaQueryList.addEventListener",
      has: "window.window.onDidChangeActiveColorTheme"
    }),
    showInformationMessage: web({
      ...MESSAGE,
      has: "web.Notification window.window.showInformationMessage"
    }),
    showWarningMessage: web({
      ...MESSAGE,
      has: "web.Notification window.window.showWarningMessage"
    }),
    showErrorMessage: web({
      ...MESSAGE,
      has: "web.Notification window.window.showErrorMessage"
    }),
    showOpenDialog: web({
      api: "showOpenFilePicker",
      has: "web.showOpenFilePicker web.showDirectoryPicker page.showOpenFilePicker window.window.showOpenDialog"
    }),
    showSaveDialog: web({
      api: "showSaveFilePicker",
      has: "web.showSaveFilePicker page.showSaveFilePicker window.window.showSaveDialog"
    }),
    registerUriHandler: web({ api: "Navigator.registerProtocolHandler" }),
    createWebviewPanel: chrome({
      api: "tabs.create",
      why: "window.open takes a URL, not an extension's own page",
      has: "web.chrome.tabs.create"
    }),
    registerWebviewViewProvider: chrome({
      api: "sidePanel.setOptions",
      why: "No web API adds a view to the browser's own frame",
      has: "web.chrome.sidePanel.open"
    }),
    createStatusBarItem: chrome({
      api: "action.setBadgeText",
      why: "Navigator.setAppBadge badges an installed app and cannot be clicked",
      has: "web.chrome.action.setBadgeText web.chrome.action.setTitle web.chrome.action.onClicked"
    }),
    showQuickPick: asIs({
      why: "A select element is page DOM, not an editor prompt",
      has: "window.window.showQuickPick"
    }),
    showInputBox: asIs({
      why: "window.prompt blocks, which the host cannot",
      has: "window.window.showInputBox"
    }),
    withProgress: asIs({
      why: "A progress element is page DOM",
      has: "window.window.withProgress"
    }),
    showWorkspaceFolderPick: asIs({ has: "window.window.showWorkspaceFolderPick" }),
    showTextDocument: asIs({ has: "window.window.showTextDocument" }),
    activeTextEditor: asIs({ has: "window.window.activeTextEditor" }),
    onDidChangeActiveTextEditor: asIs({ has: "window.window.onDidChangeActiveTextEditor" }),
    createTextEditorDecorationType: asIs({ why: "CSS Custom Highlight ranges over DOM, not editor text" }),
    createOutputChannel: asIs({ why: "console writes to the developer log, not a channel the user opens" }),
    ...asIsEach({
      names: `visibleTextEditors visibleNotebookEditors activeNotebookEditor terminals activeTerminal
        onDidChangeVisibleTextEditors onDidChangeTextEditorSelection onDidChangeTextEditorVisibleRanges
        onDidChangeTextEditorOptions onDidChangeTextEditorViewColumn onDidChangeVisibleNotebookEditors
        onDidChangeActiveNotebookEditor onDidChangeNotebookEditorSelection onDidChangeNotebookEditorVisibleRanges
        onDidChangeActiveTerminal onDidOpenTerminal onDidCloseTerminal onDidChangeTerminalState
        onDidChangeTerminalShellIntegration onDidStartTerminalShellExecution onDidEndTerminalShellExecution
        showNotebookDocument createQuickPick createInputBox setStatusBarMessage
        withScmProgress createTerminal registerTreeDataProvider createTreeView registerWebviewPanelSerializer
        registerCustomEditorProvider registerTerminalLinkProvider registerTerminalProfileProvider
        registerFileDecorationProvider`
    })
  }
};
