// The classes and enums `vscode` itself exports
import { asIs, asIsEach, web } from "./kinds.ts";
import type { Namespaces } from "./kinds.ts";

export const VALUES: Namespaces = {
  vscode: {
    Uri: web({
      api: "URL",
      native: true
    }),
    CancellationTokenSource: web({
      api: "AbortController",
      native: true
    }),
    CancellationError: web({
      api: "DOMException",
      native: true
    }),
    EventEmitter: web({
      api: "EventTarget",
      native: true
    }),
    Disposable: web({
      api: "Symbol.dispose",
      native: true
    }),
    FileSystemError: web({
      api: "DOMException",
      has: "web.navigator.storage.getDirectory"
    }),
    DataTransfer: web({ api: "DataTransfer" }),
    DataTransferItem: web({ api: "DataTransferItem" }),
    FileType: asIs({
      why: "FileSystemHandle.kind has no symbolic link",
      has: "window.FileType"
    }),
    ColorThemeKind: asIs({ has: "window.ColorThemeKind" }),
    ProgressLocation: asIs({ has: "window.ProgressLocation" }),
    QuickPickItemKind: asIs({ has: "window.QuickPickItemKind" }),
    ConfigurationTarget: asIs({ has: "window.ConfigurationTarget" }),
    UIKind: asIs({ has: "window.UIKind" }),
    FileChangeType: asIs({ has: "window.FileChangeType" }),
    Range: asIs({ why: "The DOM's Range spans nodes, not lines and characters" }),
    Selection: asIs({ why: "The DOM's Selection spans nodes, not lines and characters" }),
    ...asIsEach({
      names: `version Position ThemeColor ThemeIcon RelativePattern CodeActionKind CodeAction CodeLens MarkdownString
        Hover EvaluatableExpression InlineValueText InlineValueVariableLookup InlineValueEvaluatableExpression
        DocumentHighlight SymbolInformation DocumentSymbol TextEdit SnippetTextEdit NotebookEdit WorkspaceEdit
        SnippetString SemanticTokensLegend SemanticTokensBuilder SemanticTokens SemanticTokensEdits SemanticTokensEdit
        ParameterInformation SignatureInformation SignatureHelp CompletionItem CompletionList InlineCompletionList
        InlineCompletionItem DocumentLink Color ColorInformation ColorPresentation InlayHintLabelPart InlayHint
        FoldingRange SelectionRange CallHierarchyItem CallHierarchyIncomingCall CallHierarchyOutgoingCall
        TypeHierarchyItem LinkedEditingRanges DocumentDropOrPasteEditKind DocumentDropEdit DocumentPasteEdit Location
        DiagnosticRelatedInformation Diagnostic TerminalLink TerminalProfile FileDecoration TaskGroup ProcessExecution
        ShellExecution CustomExecution Task TreeItem QuickInputButtons NotebookRange NotebookCellOutputItem
        NotebookCellOutput NotebookCellData NotebookData NotebookCellStatusBarItem DebugAdapterExecutable
        DebugAdapterServer DebugAdapterNamedPipeServer DebugAdapterInlineImplementation Breakpoint SourceBreakpoint
        FunctionBreakpoint DebugThread DebugStackFrame TestTag TestRunRequest TestMessageStackFrame TestMessage
        TestCoverageCount FileCoverage StatementCoverage BranchCoverage DeclarationCoverage TabInputText
        TabInputTextDiff TabInputCustom TabInputWebview TabInputNotebook TabInputNotebookDiff TabInputTerminal
        TelemetryTrustedValue ChatRequestTurn ChatResponseTurn ChatResponseMarkdownPart ChatResponseFileTreePart
        ChatResponseAnchorPart ChatResponseProgressPart ChatResponseReferencePart ChatResponseCommandButtonPart
        LanguageModelChatMessage LanguageModelError McpStdioServerDefinition McpHttpServerDefinition
        LanguageModelToolCallPart LanguageModelToolResultPart LanguageModelTextPart LanguageModelPromptTsxPart
        LanguageModelToolResult TextEditorSelectionChangeKind TextEditorCursorStyle TextEditorLineNumbersStyle
        TextEditorRevealType OverviewRulerLane DecorationRangeBehavior EndOfLine InputBoxValidationSeverity
        CodeActionTriggerKind DocumentHighlightKind SymbolKind SymbolTag SignatureHelpTriggerKind CompletionItemKind
        CompletionItemTag CompletionTriggerKind InlineCompletionTriggerKind InlayHintKind FoldingRangeKind
        DocumentPasteTriggerKind IndentAction SyntaxTokenType DiagnosticSeverity DiagnosticTag
        LanguageStatusSeverity ViewColumn StatusBarAlignment TerminalLocation TerminalShellExecutionCommandLineConfidence
        ExtensionKind ExtensionMode TaskRevealKind TaskPanelKind ShellQuoting TaskScope FilePermission FileChangeType
        LogLevel TreeItemCollapsibleState TreeItemCheckboxState TerminalExitReason
        EnvironmentVariableMutatorType TextDocumentChangeReason TextDocumentSaveReason NotebookEditorRevealType
        NotebookCellKind NotebookControllerAffinity NotebookCellStatusBarAlignment DebugConsoleMode
        DebugConfigurationProviderTriggerKind CommentThreadCollapsibleState CommentMode CommentThreadState
        TestRunProfileKind ChatResultFeedbackKind LanguageModelChatMessageRole LanguageModelChatToolMode`
    })
  }
};
