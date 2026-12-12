// How each entrypoint kind that registers one thing registers it with VS Code

import type * as vscodeTypes from "vscode";
import type { ExtensionContext } from "vscode";

import type { Entrypoint } from "#entrypoint/define.ts";
import type { EntrypointKind } from "#entrypoint/define.ts";
import type { Tag } from "#runtime/relay/generation-clock.ts";
import { openRequest } from "#runtime/relay/request-channels.ts";

import { GUTTER_REGISTRATIONS } from "./gutter/index.ts";
import { languageFeature, workspaceSymbolProvider } from "./language-registrations.ts";
import { LISTENER_REGISTRATIONS } from "./listener-registrations.ts";
import { PLATFORM_REGISTRATIONS } from "./platform-registrations.ts";
import { titleBarAction } from "./title-bar/title-bar-action.ts";
import { UI_REGISTRATIONS } from "./ui-registrations.ts";

type Kinds = typeof EntrypointKind;
type RegistrationKind = Exclude<Entrypoint["kind"], Kinds["EXTENSION"]>;
/** Makes the `fetch` that belongs to one generation of an entrypoint, where requests are relayed. */
export type FetchAs = ((tag: Tag) => typeof fetch) | undefined;
/** Registers one kind of entrypoint with VS Code. */
export type Register<Kind extends RegistrationKind> = (parts: {
  vscode: typeof vscodeTypes;
  definition: Extract<Entrypoint, { kind: Kind }>;
  context: ExtensionContext;
  fetchAs?: FetchAs;
}) => { dispose(): unknown };

export const REGISTRATIONS: { [Kind in RegistrationKind]: Register<Kind> } = {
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
  titleBarAction,
  ...PLATFORM_REGISTRATIONS,
  ...UI_REGISTRATIONS,
  ...LISTENER_REGISTRATIONS,
  ...GUTTER_REGISTRATIONS
};

// A method's parameter is checked both ways, so the registration of one kind fits where the one of any kind is asked
type AnyRegister = {
  register(parts: Parameters<Register<RegistrationKind>>[0]): { dispose(): unknown };
}["register"];

/** Registers what the definition names. */
export function register(parts: Parameters<AnyRegister>[0]) {
  const registerKind: AnyRegister = REGISTRATIONS[parts.definition.kind];
  return registerKind(parts);
}
