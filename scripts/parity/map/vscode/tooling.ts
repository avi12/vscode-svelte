// Editor intelligence and tooling: the web has no counterpart for any of it
import { asIs, asIsEach } from "./kinds.ts";
import type { Namespaces } from "./kinds.ts";

export const TOOLING: Namespaces = {
  languages: asIsEach({
    names: `getLanguages setTextDocumentLanguage match getDiagnostics onDidChangeDiagnostics createDiagnosticCollection
      createLanguageStatusItem registerCompletionItemProvider registerInlineCompletionItemProvider
      registerCodeActionsProvider registerCodeLensProvider registerDefinitionProvider registerImplementationProvider
      registerTypeDefinitionProvider registerDeclarationProvider registerHoverProvider
      registerEvaluatableExpressionProvider registerInlineValuesProvider registerDocumentHighlightProvider
      registerDocumentSymbolProvider registerWorkspaceSymbolProvider registerReferenceProvider registerRenameProvider
      registerDocumentSemanticTokensProvider registerDocumentRangeSemanticTokensProvider
      registerDocumentFormattingEditProvider registerDocumentRangeFormattingEditProvider
      registerOnTypeFormattingEditProvider registerSignatureHelpProvider registerDocumentLinkProvider
      registerColorProvider registerInlayHintsProvider registerFoldingRangeProvider registerSelectionRangeProvider
      registerCallHierarchyProvider registerTypeHierarchyProvider registerLinkedEditingRangeProvider
      registerDocumentDropEditProvider registerDocumentPasteEditProvider setLanguageConfiguration`
  }),
  notebooks: asIsEach({
    names: "createNotebookController registerNotebookCellStatusBarItemProvider createRendererMessaging"
  }),
  scm: asIsEach({ names: "inputBox createSourceControl" }),
  debug: {
    startDebugging: asIs({ why: "chrome.debugger drives tabs over the DevTools protocol, not debug adapters" }),
    ...asIsEach({
      names: `activeDebugSession activeDebugConsole breakpoints activeStackItem onDidChangeActiveDebugSession
        onDidStartDebugSession onDidReceiveDebugSessionCustomEvent onDidTerminateDebugSession onDidChangeBreakpoints
        onDidChangeActiveStackItem registerDebugConfigurationProvider registerDebugAdapterDescriptorFactory
        registerDebugAdapterTrackerFactory stopDebugging addBreakpoints removeBreakpoints asDebugSourceUri`
    })
  },
  tasks: asIsEach({
    names: `registerTaskProvider fetchTasks executeTask taskExecutions onDidStartTask onDidEndTask
      onDidStartTaskProcess onDidEndTaskProcess`
  }),
  comments: asIsEach({ names: "createCommentController" }),
  tests: asIsEach({ names: "createTestController" }),
  chat: asIsEach({ names: "createChatParticipant" }),
  lm: {
    selectChatModels: asIs({ why: "The Prompt API is neither a standard nor in the libraries" }),
    ...asIsEach({
      names: `onDidChangeChatModels tools registerTool invokeTool registerMcpServerDefinitionProvider
        registerLanguageModelChatProvider`
    })
  }
};
