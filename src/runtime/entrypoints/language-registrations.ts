// How the language feature entrypoints register: each names one `languages.register...` function

import type { Register } from "./registrations.ts";

type RegisterFeature = Register<"languageFeature">;
type RegisterWorkspaceSymbols = Register<"workspaceSymbolProvider">;

/** Registers an entrypoint that provides a language feature for a selector of documents. */
export function languageFeature({
  vscode,
  definition: { feature, selector, createProvider, extra = [] },
  context
}: Parameters<RegisterFeature>[0]) {
  const register = Object(vscode.languages)[feature];
  if (typeof register !== "function") {
    throw new TypeError(`This VS Code has no languages.${feature}`);
  }

  return register.call(vscode.languages, selector, createProvider(context), ...extra);
}

/** Registers an entrypoint that provides workspace symbols. */
export function workspaceSymbolProvider({
  vscode,
  definition: { createProvider },
  context
}: Parameters<RegisterWorkspaceSymbols>[0]) {
  return vscode.languages.registerWorkspaceSymbolProvider(createProvider(context));
}
