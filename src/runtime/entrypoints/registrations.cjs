// @ts-check
// How each entrypoint kind that registers one thing registers it with VS Code
"use strict";
const { languageFeature, workspaceSymbolProvider } = require("./language-registrations.cjs");
const { LISTENER_REGISTRATIONS } = require("./listener-registrations.cjs");
const { PLATFORM_REGISTRATIONS } = require("./platform-registrations.cjs");
const { openRequest } = require("../relay/request-channels.cjs");
const { UI_REGISTRATIONS } = require("./ui-registrations.cjs");

/** @typedef {import("../../entrypoint/define.ts").Entrypoint} Entrypoint */
/** @typedef {typeof import("../../entrypoint/define.ts").EntrypointKind} Kinds */
/** @typedef {Exclude<Entrypoint["kind"], Kinds["EXTENSION"]>} RegistrationKind */
/** @typedef {((tag: import("../relay/generation-clock.cjs").Tag) => typeof fetch) | undefined} FetchAs */
/**
 * @template {RegistrationKind} K
 * @typedef {(parts: {
 *   vscode: typeof import("vscode"),
 *   definition: Extract<Entrypoint, { kind: K }>,
 *   context: import("vscode").ExtensionContext,
 *   fetchAs?: FetchAs
 * }) => { dispose(): unknown }} Register
 */

/** @type {{ [K in RegistrationKind]: Register<K> }} */
const REGISTRATIONS = {
  // The manifest declares settings and view containers, so there is nothing to register
  settings: () => ({ dispose() {} }),
  viewContainer: () => ({ dispose() {} }),
  command: ({ vscode, definition: { command, callback, thisArg } }) =>
    vscode.commands.registerCommand(command, callback, thisArg),
  webviewViewProvider: ({ vscode, definition: { viewId, createProvider, options }, context }) =>
    vscode.window.registerWebviewViewProvider(viewId, createProvider(context), options),
  customEditorProvider: ({ vscode, definition: { viewType, createProvider, options }, context }) =>
    vscode.window.registerCustomEditorProvider(viewType, createProvider(context), options),
  treeDataProvider({ vscode, definition: { viewId, createProvider, options, onTreeView }, context }) {
    const view = vscode.window.createTreeView(viewId, {
      ...options,
      treeDataProvider: createProvider(context)
    });
    onTreeView?.(view, context);
    return view;
  },
  webviewPanelSerializer: ({ vscode, definition: { viewType, createSerializer }, context }) =>
    vscode.window.registerWebviewPanelSerializer(viewType, createSerializer(context)),
  uriHandler: ({ vscode, definition: { createHandler }, context }) =>
    vscode.window.registerUriHandler(createHandler(context)),
  textDocumentContentProvider: ({ vscode, definition: { scheme, createProvider }, context }) =>
    vscode.workspace.registerTextDocumentContentProvider(scheme, createProvider(context)),
  fileSystemProvider: ({ vscode, definition: { scheme, createProvider, options }, context }) =>
    vscode.workspace.registerFileSystemProvider(scheme, createProvider(context), options),
  notebookSerializer: ({ vscode, definition: { notebookType, createSerializer, options }, context }) =>
    vscode.workspace.registerNotebookSerializer(notebookType, createSerializer(context), options),
  taskProvider: ({ vscode, definition: { type, createProvider }, context }) =>
    vscode.tasks.registerTaskProvider(type, createProvider(context)),
  terminalProfileProvider: ({ vscode, definition: { id, createProvider }, context }) =>
    vscode.window.registerTerminalProfileProvider(id, createProvider(context)),
  authenticationProvider: ({ vscode, definition: { id, label, createProvider, options }, context }) =>
    vscode.authentication.registerAuthenticationProvider(id, label, createProvider(context), options),
  languageModelTool: ({ vscode, definition: { name, createTool }, context }) =>
    vscode.lm.registerTool(name, createTool(context)),
  chatParticipant({ vscode, definition: { id, createHandler, onParticipant }, context }) {
    const participant = vscode.chat.createChatParticipant(id, createHandler(context));
    onParticipant?.(participant, context);
    return participant;
  },
  request: openRequest,
  languageFeature,
  workspaceSymbolProvider,
  ...PLATFORM_REGISTRATIONS,
  ...UI_REGISTRATIONS,
  ...LISTENER_REGISTRATIONS
};

/**
 * Registers what the definition names.
 * @param {Parameters<Register<any>>[0]} parts
 */
function register(parts) {
  const kind = /** @type {RegistrationKind} */ (parts.definition.kind);
  return /** @type {Register<any>} */ (REGISTRATIONS[kind])(parts);
}

module.exports = {
  register,
  REGISTRATIONS
};
