// How the language feature entrypoints register: each names one `languages.register...` function

import type { Disposable } from "vscode";

import type { Register } from "./registrations.ts";

type RegisterFeature = Register<"languageFeature">;
type RegisterWorkspaceSymbols = Register<"workspaceSymbolProvider">;

/** A function of `vscode.languages` that registers a provider. */
function isProviderRegistration(value: unknown): value is (...args: unknown[]) => Disposable {
  return typeof value === "function";
}

/** Registers an entrypoint that provides a language feature for a selector of documents. */
export function languageFeature({
  vscode,
  definition: { feature, selector, createProvider, extra = [] },
  context
}: Parameters<RegisterFeature>[0]) {
  const languages: Partial<Record<string, unknown>> = vscode.languages;
  const register = languages[feature];
  if (!isProviderRegistration(register)) {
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
