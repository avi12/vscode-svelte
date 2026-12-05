// The language features, each registered for a language of its own
import { defineCase } from "./shared.ts";
import type { Defined } from "./shared.ts";

const SELECTOR = `selector: { language: "hotdefine" }`;
const PROVIDER = "createProvider: () => (ran(), {} as never)";

/** The features whose registration takes a selector and a provider alone. */
const PLAIN = [
  "defineCompletionItemProvider",
  "defineInlineCompletionItemProvider",
  "defineCodeActionsProvider",
  "defineCodeLensProvider",
  "defineDefinitionProvider",
  "defineDeclarationProvider",
  "defineImplementationProvider",
  "defineTypeDefinitionProvider",
  "defineReferenceProvider",
  "defineEvaluatableExpressionProvider",
  "defineInlineValuesProvider",
  "defineDocumentHighlightProvider",
  "defineDocumentSymbolProvider",
  "defineRenameProvider",
  "defineDocumentFormattingEditProvider",
  "defineDocumentRangeFormattingEditProvider",
  "defineSignatureHelpProvider",
  "defineDocumentLinkProvider",
  "defineColorProvider",
  "defineInlayHintsProvider",
  "defineFoldingRangeProvider",
  "defineSelectionRangeProvider",
  "defineCallHierarchyProvider",
  "defineTypeHierarchyProvider",
  "defineLinkedEditingRangeProvider",
  "defineDocumentDropEditProvider"
];

const DEFINED: Defined[] = [
  ...PLAIN.map(define => ({
    define,
    body: `{ ${SELECTOR}, ${PROVIDER} }`
  })),
  {
    define: "defineDocumentSemanticTokensProvider",
    uses: "SemanticTokensLegend",
    body: `{ ${SELECTOR}, ${PROVIDER}, extra: [new SemanticTokensLegend(["type"])] }`
  },
  {
    define: "defineDocumentRangeSemanticTokensProvider",
    uses: "SemanticTokensLegend",
    body: `{ ${SELECTOR}, ${PROVIDER}, extra: [new SemanticTokensLegend(["type"])] }`
  },
  {
    define: "defineOnTypeFormattingEditProvider",
    body: `{ ${SELECTOR}, ${PROVIDER}, extra: ["}"] }`
  },
  {
    define: "defineDocumentPasteEditProvider",
    body: `{ ${SELECTOR}, ${PROVIDER}, extra: [{ providedPasteEditKinds: [], pasteMimeTypes: ["text/plain"] }] }`
  },
  {
    define: "defineWorkspaceSymbolProvider",
    body: `{ ${PROVIDER} }`
  }
];

export const languageDefineCases = DEFINED.map(defineCase);
