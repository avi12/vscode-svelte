// @ts-check
// How the language feature entrypoints register: each names one `languages.register...` function
"use strict";

/**
 * @typedef {import("./registrations.cjs").Register<"languageFeature">} RegisterFeature
 * @typedef {import("./registrations.cjs").Register<"workspaceSymbolProvider">} RegisterWorkspaceSymbols
 */

/** @type {RegisterFeature} */
function languageFeature({ vscode, definition: { feature, selector, createProvider, extra = [] }, context }) {
  const register = Object(vscode.languages)[feature];
  if (typeof register !== "function") {
    throw new TypeError(`This VS Code has no languages.${feature}`);
  }

  return register.call(vscode.languages, selector, createProvider(context), ...extra);
}

/** @type {RegisterWorkspaceSymbols} */
function workspaceSymbolProvider({ vscode, definition: { createProvider }, context }) {
  return vscode.languages.registerWorkspaceSymbolProvider(createProvider(context));
}

module.exports = {
  languageFeature,
  workspaceSymbolProvider
};
