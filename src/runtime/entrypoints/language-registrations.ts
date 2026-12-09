// How the language feature entrypoints register: each names one `languages.register...` function

type RegisterFeature = import("./registrations.ts").Register<"languageFeature">;
type RegisterWorkspaceSymbols = import("./registrations.ts").Register<"workspaceSymbolProvider">;

/**
 *
 */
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

/**
 *
 */
export function workspaceSymbolProvider({
  vscode,
  definition: { createProvider },
  context
}: Parameters<RegisterWorkspaceSymbols>[0]) {
  return vscode.languages.registerWorkspaceSymbolProvider(createProvider(context));
}
