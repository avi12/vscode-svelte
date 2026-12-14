// The platform, window and listener registrations
import { defineCase } from "./shared.ts";
import type { Defined } from "./shared.ts";

const DEFINED: Defined[] = [
  {
    define: "defineCustomEditorProvider",
    body: `{ viewType: "hot.d.editor", createProvider: () => (ran(), {} as never) }`
  },
  {
    define: "defineCustomReadonlyEditorProvider",
    body: `{ viewType: "hot.d.readonly", createProvider: () => (ran(), {} as never) }`
  },
  {
    define: "defineWebviewPanelSerializer",
    body: `{ viewType: "hot.d.panel", createSerializer: () => (ran(), { deserializeWebviewPanel: async () => {} }) }`
  },
  {
    define: "defineUriHandler",
    body: `{ createHandler: () => (ran(), { handleUri() {} }) }`
  },
  {
    define: "defineTextDocumentContentProvider",
    body: `{ scheme: "hotdoc", createProvider: () => (ran(), {} as never) }`
  },
  {
    define: "defineFileSystemProvider",
    body: `{ scheme: "hotfs", createProvider: () => (ran(), { onDidChangeFile: new EventEmitter().event } as never) }`,
    uses: "EventEmitter"
  },
  {
    define: "defineTaskProvider",
    body: `{ type: "hot-task", createProvider: () => (ran(), {} as never) }`
  },
  {
    define: "defineTerminalProfileProvider",
    body: `{ id: "hot.d.profile", createProvider: () => (ran(), {} as never) }`
  },
  {
    define: "defineChatParticipant",
    body: `{ id: "hot.d.chat", createHandler: () => (ran(), async () => {}) }`,
    contributes: {
      path: ["contributes", "chatParticipants"],
      value: [
        {
          id: "hot.d.chat",
          name: "hotd",
          description: "chat"
        }
      ]
    }
  },
  {
    define: "defineTerminalLinkProvider",
    body: `{ createProvider: () => (ran(), { provideTerminalLinks: () => [], handleTerminalLink() {} }) }`
  },
  {
    define: "defineFileDecorations",
    body: `{ createProvider: () => (ran(), {} as never) }`
  },
  {
    define: "defineDebugAdapterDescriptorFactory",
    body: `{ debugType: "hotdebug", createFactory: () => (ran(), {} as never) }`
  },
  {
    define: "defineDebugConfigurationProvider",
    body: `{ debugType: "hotdebug", createProvider: () => (ran(), {} as never) }`
  },
  {
    define: "defineDebugAdapterTrackerFactory",
    body: `{ debugType: "hotdebug", createFactory: () => (ran(), {} as never) }`
  },
  {
    define: "defineNotebookCellStatusBarItemProvider",
    body: `{ notebookType: "hot-notebook", createProvider: () => (ran(), {} as never) }`
  },
  {
    define: "defineNotebookController",
    body: `{ id: "hot.d.controller", notebookType: "hot-notebook", label: "Hot", onController: ran }`
  },
  {
    define: "defineSourceControl",
    body: `{ id: "hotscm", label: "Hot", onSourceControl: ran }`
  },
  {
    define: "defineCommentController",
    body: `{ id: "hot.d.comments", label: "Hot", onController: ran }`
  },
  {
    define: "defineDecorations",
    body: `{ options: { color: "red" }, onDecorationType: ran }`
  },
  {
    define: "defineEditorPreviews",
    body: `{ languages: ["plaintext"], find: () => (ran(), []) }`,
    trigger: `await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ content: "x" }))`
  },
  {
    define: "defineSurround",
    body: `{ languages: ["plaintext"], components: () => (ran(), []) }`,
    trigger: `const doc = await vscode.workspace.openTextDocument({ content: "abc" }); await vscode.window.showTextDocument(doc); await vscode.commands.executeCommand("vscode.executeCodeActionProvider", doc.uri, new vscode.Range(0, 0, 0, 2))`
  },
  {
    define: "defineSymbolDocs",
    body: `{ languages: ["plaintext"], symbols: [{ kind: "markup-tag", name: "Hot", description: "Hot." }], onDocs: ran }`,
    trigger: `const doc = await vscode.workspace.openTextDocument({ content: "<Hot />" }); await vscode.window.showTextDocument(doc); await vscode.commands.executeCommand("vscode.executeHoverProvider", doc.uri, new vscode.Position(0, 2))`
  },
  {
    define: "defineCursors",
    body: `{ languages: ["plaintext"], cursors: {}, onCursors: ran }`
  },
  {
    define: "defineLanguageClient",
    body: `{ createClient: () => (ran(), { start: async () => {}, stop: async () => {} }) }`
  },
  {
    define: "defineMcpServerDefinitionProvider",
    body: `{ id: "hot.d.mcp", createProvider: () => (ran(), { provideMcpServerDefinitions: () => [] }) }`,
    contributes: {
      path: ["contributes", "mcpServerDefinitionProviders"],
      value: [
        {
          id: "hot.d.mcp",
          label: "Hot"
        }
      ]
    }
  },
  {
    define: "defineLanguageModelChatProvider",
    body: `{ vendor: "hotvendor", createProvider: () => (ran(), {} as never) }`,
    contributes: {
      path: ["contributes", "languageModelChatProviders"],
      value: [
        {
          vendor: "hotvendor",
          displayName: "Hot"
        }
      ]
    }
  },
  {
    define: "defineTextEditorCommand",
    body: `{ command: "hot.d.textEditor", callback: ran }`,
    trigger: `await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ content: "x" })); await vscode.commands.executeCommand("hot.d.textEditor")`
  },
  {
    define: "defineQuickPick",
    body: `{ command: "hot.d.quickPick", onQuickPick: ran }`,
    trigger: `await vscode.commands.executeCommand("hot.d.quickPick"); await vscode.commands.executeCommand("workbench.action.closeQuickOpen")`
  },
  {
    define: "defineInputBox",
    body: `{ command: "hot.d.inputBox", onInputBox: ran }`,
    trigger: `await vscode.commands.executeCommand("hot.d.inputBox"); await vscode.commands.executeCommand("workbench.action.closeQuickOpen")`
  },
  {
    define: "defineOutputChannel",
    body: `{ name: "Hot d", onChannel: ran }`
  },
  {
    define: "defineLogOutputChannel",
    body: `{ name: "Hot d log", onChannel: ran }`
  },
  {
    define: "defineLanguageStatusItem",
    body: `{ id: "hot.d.status", selector: { language: "hotdefine" }, onItem: ran }`
  },
  {
    define: "defineEventListener",
    body: `{ getEvent: () => (ran(), workspace.onDidSaveTextDocument), listener() {} }`,
    uses: "workspace"
  },
  {
    define: "defineFileSystemWatcher",
    body: `{ globPattern: "**/*.hotwatched", onWatcher: ran }`
  },
  {
    define: "defineTelemetryLogger",
    body: `{ createSender: () => ({ sendEventData() {}, sendErrorData() {} }), onLogger: ran }`
  },
  {
    define: "defineRendererMessaging",
    body: `{ rendererId: "hot-renderer", onMessaging: ran }`
  }
];

export const platformDefineCases = DEFINED.map(defineCase);
