// The entrypoints that register one language feature: each is `languages.register<Feature>` with its selector, its
// provider and whatever else that function takes
import type { DocumentSelector, ExtensionContext, languages } from "vscode";

import { EntrypointKind } from "#entrypoint/kinds.ts";

/** The `languages` functions that take a document selector first and a provider second. */
export const LANGUAGE_FEATURES = [
  "registerCompletionItemProvider",
  "registerInlineCompletionItemProvider",
  "registerCodeActionsProvider",
  "registerCodeLensProvider",
  "registerDefinitionProvider",
  "registerDeclarationProvider",
  "registerImplementationProvider",
  "registerTypeDefinitionProvider",
  "registerReferenceProvider",
  "registerHoverProvider",
  "registerEvaluatableExpressionProvider",
  "registerInlineValuesProvider",
  "registerDocumentHighlightProvider",
  "registerDocumentSymbolProvider",
  "registerRenameProvider",
  "registerDocumentSemanticTokensProvider",
  "registerDocumentRangeSemanticTokensProvider",
  "registerDocumentFormattingEditProvider",
  "registerDocumentRangeFormattingEditProvider",
  "registerOnTypeFormattingEditProvider",
  "registerSignatureHelpProvider",
  "registerDocumentLinkProvider",
  "registerColorProvider",
  "registerInlayHintsProvider",
  "registerFoldingRangeProvider",
  "registerSelectionRangeProvider",
  "registerCallHierarchyProvider",
  "registerTypeHierarchyProvider",
  "registerLinkedEditingRangeProvider",
  "registerDocumentDropEditProvider",
  "registerDocumentPasteEditProvider"
] as const;

/** The name of one of {@link LANGUAGE_FEATURES}. */
export type LanguageFeatureName = (typeof LANGUAGE_FEATURES)[number];

type Registrar<Feature extends LanguageFeatureName> = (typeof languages)[Feature];

/** What a feature's function takes after the selector and the provider. */
type ExtraArguments<Feature extends LanguageFeatureName> =
  Registrar<Feature> extends (selector: never, provider: never, ...rest: infer Rest) => unknown ? Rest : never;

/** `extra` is optional when the function takes nothing more or only optional arguments. */
type ExtraProperty<Feature extends LanguageFeatureName> =
  [] extends ExtraArguments<Feature>
    ? {
        /** What `languages.register...` takes after the provider. */
        extra?: ExtraArguments<Feature>;
      }
    : {
        /** What `languages.register...` takes after the provider. */
        extra: ExtraArguments<Feature>;
      };

/** The arguments of one `languages.register...Provider` function. */
export type LanguageFeatureRegistration<Feature extends LanguageFeatureName> = ExtraProperty<Feature> & {
  /** The documents the provider serves: a language id, a glob or a filter, or a list of them. */
  selector: DocumentSelector;
  /** Creates the provider on activation. */
  createProvider(
    context: ExtensionContext
  ): Registrar<Feature> extends (selector: never, provider: infer Provider, ...rest: never[]) => unknown
    ? Provider
    : never;
};

/** What an entrypoint of a language feature holds, whichever feature. */
export interface LanguageFeatureEntrypoint {
  kind: typeof EntrypointKind.LANGUAGE_FEATURE;
  feature: LanguageFeatureName;
  selector: DocumentSelector;
  createProvider(context: ExtensionContext): unknown;
  extra?: readonly unknown[];
}

function languageFeature<Feature extends LanguageFeatureName>({
  feature,
  registration
}: {
  feature: Feature;
  registration: LanguageFeatureRegistration<Feature>;
}) {
  return {
    ...registration,
    feature,
    kind: EntrypointKind.LANGUAGE_FEATURE
  };
}

/** The arguments of `languages.registerWorkspaceSymbolProvider`, which takes no selector. */
export interface WorkspaceSymbolRegistration {
  createProvider(context: ExtensionContext): Parameters<typeof languages.registerWorkspaceSymbolProvider>[0];
}

/** An entrypoint for `languages.registerCompletionItemProvider`. */
export function defineCompletionItemProvider(
  registration: LanguageFeatureRegistration<"registerCompletionItemProvider">
) {
  return languageFeature({
    feature: "registerCompletionItemProvider",
    registration
  });
}

/** An entrypoint for `languages.registerInlineCompletionItemProvider`. */
export function defineInlineCompletionItemProvider(
  registration: LanguageFeatureRegistration<"registerInlineCompletionItemProvider">
) {
  return languageFeature({
    feature: "registerInlineCompletionItemProvider",
    registration
  });
}

/** An entrypoint for `languages.registerCodeActionsProvider`. */
export function defineCodeActionsProvider(registration: LanguageFeatureRegistration<"registerCodeActionsProvider">) {
  return languageFeature({
    feature: "registerCodeActionsProvider",
    registration
  });
}

/** An entrypoint for `languages.registerCodeLensProvider`. */
export function defineCodeLensProvider(registration: LanguageFeatureRegistration<"registerCodeLensProvider">) {
  return languageFeature({
    feature: "registerCodeLensProvider",
    registration
  });
}

/** An entrypoint for `languages.registerDefinitionProvider`. */
export function defineDefinitionProvider(registration: LanguageFeatureRegistration<"registerDefinitionProvider">) {
  return languageFeature({
    feature: "registerDefinitionProvider",
    registration
  });
}

/** An entrypoint for `languages.registerDeclarationProvider`. */
export function defineDeclarationProvider(registration: LanguageFeatureRegistration<"registerDeclarationProvider">) {
  return languageFeature({
    feature: "registerDeclarationProvider",
    registration
  });
}

/** An entrypoint for `languages.registerImplementationProvider`. */
export function defineImplementationProvider(
  registration: LanguageFeatureRegistration<"registerImplementationProvider">
) {
  return languageFeature({
    feature: "registerImplementationProvider",
    registration
  });
}

/** An entrypoint for `languages.registerTypeDefinitionProvider`. */
export function defineTypeDefinitionProvider(
  registration: LanguageFeatureRegistration<"registerTypeDefinitionProvider">
) {
  return languageFeature({
    feature: "registerTypeDefinitionProvider",
    registration
  });
}

/** An entrypoint for `languages.registerReferenceProvider`. */
export function defineReferenceProvider(registration: LanguageFeatureRegistration<"registerReferenceProvider">) {
  return languageFeature({
    feature: "registerReferenceProvider",
    registration
  });
}

/** An entrypoint for `languages.registerHoverProvider`. */
export function defineHoverProvider(registration: LanguageFeatureRegistration<"registerHoverProvider">) {
  return languageFeature({
    feature: "registerHoverProvider",
    registration
  });
}

/** An entrypoint for `languages.registerEvaluatableExpressionProvider`. */
export function defineEvaluatableExpressionProvider(
  registration: LanguageFeatureRegistration<"registerEvaluatableExpressionProvider">
) {
  return languageFeature({
    feature: "registerEvaluatableExpressionProvider",
    registration
  });
}

/** An entrypoint for `languages.registerInlineValuesProvider`. */
export function defineInlineValuesProvider(registration: LanguageFeatureRegistration<"registerInlineValuesProvider">) {
  return languageFeature({
    feature: "registerInlineValuesProvider",
    registration
  });
}

/** An entrypoint for `languages.registerDocumentHighlightProvider`. */
export function defineDocumentHighlightProvider(
  registration: LanguageFeatureRegistration<"registerDocumentHighlightProvider">
) {
  return languageFeature({
    feature: "registerDocumentHighlightProvider",
    registration
  });
}

/** An entrypoint for `languages.registerDocumentSymbolProvider`. */
export function defineDocumentSymbolProvider(
  registration: LanguageFeatureRegistration<"registerDocumentSymbolProvider">
) {
  return languageFeature({
    feature: "registerDocumentSymbolProvider",
    registration
  });
}

/** An entrypoint for `languages.registerRenameProvider`. */
export function defineRenameProvider(registration: LanguageFeatureRegistration<"registerRenameProvider">) {
  return languageFeature({
    feature: "registerRenameProvider",
    registration
  });
}

/** An entrypoint for `languages.registerDocumentSemanticTokensProvider`. */
export function defineDocumentSemanticTokensProvider(
  registration: LanguageFeatureRegistration<"registerDocumentSemanticTokensProvider">
) {
  return languageFeature({
    feature: "registerDocumentSemanticTokensProvider",
    registration
  });
}

/** An entrypoint for `languages.registerDocumentRangeSemanticTokensProvider`. */
export function defineDocumentRangeSemanticTokensProvider(
  registration: LanguageFeatureRegistration<"registerDocumentRangeSemanticTokensProvider">
) {
  return languageFeature({
    feature: "registerDocumentRangeSemanticTokensProvider",
    registration
  });
}

/** An entrypoint for `languages.registerDocumentFormattingEditProvider`. */
export function defineDocumentFormattingEditProvider(
  registration: LanguageFeatureRegistration<"registerDocumentFormattingEditProvider">
) {
  return languageFeature({
    feature: "registerDocumentFormattingEditProvider",
    registration
  });
}

/** An entrypoint for `languages.registerDocumentRangeFormattingEditProvider`. */
export function defineDocumentRangeFormattingEditProvider(
  registration: LanguageFeatureRegistration<"registerDocumentRangeFormattingEditProvider">
) {
  return languageFeature({
    feature: "registerDocumentRangeFormattingEditProvider",
    registration
  });
}

/** An entrypoint for `languages.registerOnTypeFormattingEditProvider`. */
export function defineOnTypeFormattingEditProvider(
  registration: LanguageFeatureRegistration<"registerOnTypeFormattingEditProvider">
) {
  return languageFeature({
    feature: "registerOnTypeFormattingEditProvider",
    registration
  });
}

/** An entrypoint for `languages.registerSignatureHelpProvider`. */
export function defineSignatureHelpProvider(
  registration: LanguageFeatureRegistration<"registerSignatureHelpProvider">
) {
  return languageFeature({
    feature: "registerSignatureHelpProvider",
    registration
  });
}

/** An entrypoint for `languages.registerDocumentLinkProvider`. */
export function defineDocumentLinkProvider(registration: LanguageFeatureRegistration<"registerDocumentLinkProvider">) {
  return languageFeature({
    feature: "registerDocumentLinkProvider",
    registration
  });
}

/** An entrypoint for `languages.registerColorProvider`. */
export function defineColorProvider(registration: LanguageFeatureRegistration<"registerColorProvider">) {
  return languageFeature({
    feature: "registerColorProvider",
    registration
  });
}

/** An entrypoint for `languages.registerInlayHintsProvider`. */
export function defineInlayHintsProvider(registration: LanguageFeatureRegistration<"registerInlayHintsProvider">) {
  return languageFeature({
    feature: "registerInlayHintsProvider",
    registration
  });
}

/** An entrypoint for `languages.registerFoldingRangeProvider`. */
export function defineFoldingRangeProvider(registration: LanguageFeatureRegistration<"registerFoldingRangeProvider">) {
  return languageFeature({
    feature: "registerFoldingRangeProvider",
    registration
  });
}

/** An entrypoint for `languages.registerSelectionRangeProvider`. */
export function defineSelectionRangeProvider(
  registration: LanguageFeatureRegistration<"registerSelectionRangeProvider">
) {
  return languageFeature({
    feature: "registerSelectionRangeProvider",
    registration
  });
}

/** An entrypoint for `languages.registerCallHierarchyProvider`. */
export function defineCallHierarchyProvider(
  registration: LanguageFeatureRegistration<"registerCallHierarchyProvider">
) {
  return languageFeature({
    feature: "registerCallHierarchyProvider",
    registration
  });
}

/** An entrypoint for `languages.registerTypeHierarchyProvider`. */
export function defineTypeHierarchyProvider(
  registration: LanguageFeatureRegistration<"registerTypeHierarchyProvider">
) {
  return languageFeature({
    feature: "registerTypeHierarchyProvider",
    registration
  });
}

/** An entrypoint for `languages.registerLinkedEditingRangeProvider`. */
export function defineLinkedEditingRangeProvider(
  registration: LanguageFeatureRegistration<"registerLinkedEditingRangeProvider">
) {
  return languageFeature({
    feature: "registerLinkedEditingRangeProvider",
    registration
  });
}

/** An entrypoint for `languages.registerDocumentDropEditProvider`. */
export function defineDocumentDropEditProvider(
  registration: LanguageFeatureRegistration<"registerDocumentDropEditProvider">
) {
  return languageFeature({
    feature: "registerDocumentDropEditProvider",
    registration
  });
}

/** An entrypoint for `languages.registerDocumentPasteEditProvider`. */
export function defineDocumentPasteEditProvider(
  registration: LanguageFeatureRegistration<"registerDocumentPasteEditProvider">
) {
  return languageFeature({
    feature: "registerDocumentPasteEditProvider",
    registration
  });
}

/** An entrypoint for `languages.registerWorkspaceSymbolProvider`. */
export function defineWorkspaceSymbolProvider(registration: WorkspaceSymbolRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.WORKSPACE_SYMBOL_PROVIDER
  } as const;
}
