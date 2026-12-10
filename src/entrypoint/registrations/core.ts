// The entrypoints that register one provider, serializer or handler, each with the arguments of the VS Code function it
// is named after, and a `create` function that makes the object on activation
import type {
  authentication,
  chat,
  ExtensionContext,
  lm,
  tasks,
  TreeView,
  TreeViewOptions,
  window,
  workspace
} from "vscode";

import type { EditorContribution } from "#entrypoint/declared/editors.ts";
import type { View } from "#entrypoint/declared/views.ts";
import { EntrypointKind } from "#entrypoint/kinds.ts";

/** The arguments of `window.createTreeView`. */
export interface TreeDataRegistration<Element> {
  /** The view's id in `contributes.views`. */
  viewId: string;
  createProvider(context: ExtensionContext): TreeViewOptions<Element>["treeDataProvider"];
  options?: Omit<TreeViewOptions<Element>, "treeDataProvider">;
  /** Gets the view, to set its badge or message or to reveal an element; what it subscribes belongs in `context`. */
  onTreeView?(view: TreeView<Element>, context: ExtensionContext): void;
  /** The view's entry, written into `contributes.views` under its container. */
  view?: View;
}

/** The arguments of `window.registerWebviewPanelSerializer`. */
export interface WebviewPanelSerializerRegistration {
  /** The panels' `viewType`, which `activationEvents` names as `onWebviewPanel:<viewType>`. */
  viewType: string;
  createSerializer(context: ExtensionContext): Parameters<typeof window.registerWebviewPanelSerializer>[1];
}

/** The arguments of `window.registerUriHandler`. */
export interface UriHandlerRegistration {
  createHandler(context: ExtensionContext): Parameters<typeof window.registerUriHandler>[0];
}

/** The arguments of `workspace.registerTextDocumentContentProvider`. */
export interface TextDocumentContentRegistration {
  /** The scheme of the virtual documents' URIs. */
  scheme: string;
  createProvider(context: ExtensionContext): Parameters<typeof workspace.registerTextDocumentContentProvider>[1];
}

/** The arguments of `workspace.registerFileSystemProvider`. */
export interface FileSystemRegistration {
  /** The scheme of the file system's URIs. */
  scheme: string;
  createProvider(context: ExtensionContext): Parameters<typeof workspace.registerFileSystemProvider>[1];
  options?: Parameters<typeof workspace.registerFileSystemProvider>[2];
}

/** The arguments of `workspace.registerNotebookSerializer`. */
export interface NotebookSerializerRegistration {
  /** The `type` in `contributes.notebooks`. */
  notebookType: string;
  /** Its `contributes.notebooks` entry, which `build` and `dev` then write. */
  notebook?: EditorContribution;
  createSerializer(context: ExtensionContext): Parameters<typeof workspace.registerNotebookSerializer>[1];
  options?: Parameters<typeof workspace.registerNotebookSerializer>[2];
}

/** The arguments of `tasks.registerTaskProvider`. */
export interface TaskProviderRegistration {
  /** The `type` in `contributes.taskDefinitions`. */
  type: string;
  createProvider(context: ExtensionContext): Parameters<typeof tasks.registerTaskProvider>[1];
}

/** The arguments of `window.registerTerminalProfileProvider`. */
export interface TerminalProfileRegistration {
  /** The profile's `id` in `contributes.terminal.profiles`. */
  id: string;
  createProvider(context: ExtensionContext): Parameters<typeof window.registerTerminalProfileProvider>[1];
}

/** The arguments of `authentication.registerAuthenticationProvider`. */
export interface AuthenticationRegistration {
  /** The provider's `id` in `contributes.authentication`. */
  id: string;
  label: string;
  createProvider(context: ExtensionContext): Parameters<typeof authentication.registerAuthenticationProvider>[2];
  options?: Parameters<typeof authentication.registerAuthenticationProvider>[3];
}

/** The arguments of `lm.registerTool`. */
export interface LanguageModelToolRegistration {
  /** The tool's `name` in `contributes.languageModelTools`. */
  name: string;
  createTool(context: ExtensionContext): Parameters<typeof lm.registerTool>[1];
}

/** The arguments of `chat.createChatParticipant`. */
export interface ChatParticipantRegistration {
  /** The participant's `id` in `contributes.chatParticipants`. */
  id: string;
  createHandler(context: ExtensionContext): Parameters<typeof chat.createChatParticipant>[1];
  /** Gets the participant, to set its icon or follow-ups. */
  onParticipant?(participant: ReturnType<typeof chat.createChatParticipant>, context: ExtensionContext): void;
}

/** An entrypoint that creates one tree view over its data provider. */
export function defineTreeDataProvider<Element>(registration: TreeDataRegistration<Element>) {
  return {
    ...registration,
    kind: EntrypointKind.TREE_DATA_PROVIDER
  } as const;
}

/** An entrypoint that restores the extension's webview panels after the window reloads. */
export function defineWebviewPanelSerializer(registration: WebviewPanelSerializerRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.WEBVIEW_PANEL_SERIALIZER
  } as const;
}

/** An entrypoint that handles the extension's `vscode://` links. */
export function defineUriHandler(registration: UriHandlerRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.URI_HANDLER
  } as const;
}

/** An entrypoint that serves virtual documents of one scheme. */
export function defineTextDocumentContentProvider(registration: TextDocumentContentRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.TEXT_DOCUMENT_CONTENT_PROVIDER
  } as const;
}

/** An entrypoint that serves a virtual file system of one scheme. */
export function defineFileSystemProvider(registration: FileSystemRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.FILE_SYSTEM_PROVIDER
  } as const;
}

/** An entrypoint that reads and writes one type of notebook. */
export function defineNotebookSerializer(registration: NotebookSerializerRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.NOTEBOOK_SERIALIZER
  } as const;
}

/** An entrypoint that provides the tasks of one type. */
export function defineTaskProvider(registration: TaskProviderRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.TASK_PROVIDER
  } as const;
}

/** An entrypoint that provides one contributed terminal profile. */
export function defineTerminalProfileProvider(registration: TerminalProfileRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.TERMINAL_PROFILE_PROVIDER
  } as const;
}

/** An entrypoint that signs users in to one service. */
export function defineAuthenticationProvider(registration: AuthenticationRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.AUTHENTICATION_PROVIDER
  } as const;
}

/** An entrypoint that gives language models one tool. */
export function defineLanguageModelTool(registration: LanguageModelToolRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.LANGUAGE_MODEL_TOOL
  } as const;
}

/** An entrypoint that adds one participant to the chat. */
export function defineChatParticipant(registration: ChatParticipantRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.CHAT_PARTICIPANT
  } as const;
}

/** What a function of this module makes. */
export type RegistrationEntrypoint = ReturnType<
  | typeof defineTreeDataProvider<unknown>
  | typeof defineWebviewPanelSerializer
  | typeof defineUriHandler
  | typeof defineTextDocumentContentProvider
  | typeof defineFileSystemProvider
  | typeof defineNotebookSerializer
  | typeof defineTaskProvider
  | typeof defineTerminalProfileProvider
  | typeof defineAuthenticationProvider
  | typeof defineLanguageModelTool
  | typeof defineChatParticipant
>;
