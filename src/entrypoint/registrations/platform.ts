// The entrypoints of the platform surfaces beyond providers: terminal links, decorations, debugging, notebooks,
// testing, source control, comments, the status bar and language servers. Each is the VS Code function it is named
// after; what it makes is disposed with its context, so a hot swap registers it anew
import type {
  CommentController,
  debug,
  DebugConfigurationProviderTriggerKind,
  DecorationRenderOptions,
  ExtensionContext,
  lm,
  NotebookController,
  notebooks,
  SourceControl,
  StatusBarAlignment,
  StatusBarItem,
  TestController,
  TextEditorDecorationType,
  Uri,
  window
} from "vscode";

import { EntrypointKind } from "#entrypoint/kinds.ts";

/** The arguments of `window.registerTerminalLinkProvider`. */
export interface TerminalLinkRegistration {
  createProvider(context: ExtensionContext): Parameters<typeof window.registerTerminalLinkProvider>[0];
}

/** The arguments of `window.registerFileDecorationProvider`. */
export interface FileDecorationRegistration {
  createProvider(context: ExtensionContext): Parameters<typeof window.registerFileDecorationProvider>[0];
}

/** The arguments of `debug.registerDebugAdapterDescriptorFactory`. */
export interface DebugAdapterDescriptorRegistration {
  /** The `type` in `contributes.debuggers`. */
  debugType: string;
  createFactory(context: ExtensionContext): Parameters<typeof debug.registerDebugAdapterDescriptorFactory>[1];
}

/** The arguments of `debug.registerDebugConfigurationProvider`. */
export interface DebugConfigurationRegistration {
  /** The `type` in `contributes.debuggers`. */
  debugType: string;
  createProvider(context: ExtensionContext): Parameters<typeof debug.registerDebugConfigurationProvider>[1];
  triggerKind?: DebugConfigurationProviderTriggerKind;
}

/** The arguments of `debug.registerDebugAdapterTrackerFactory`. */
export interface DebugAdapterTrackerRegistration {
  /** The debug type to follow, or `*` for every one. */
  debugType: string;
  createFactory(context: ExtensionContext): Parameters<typeof debug.registerDebugAdapterTrackerFactory>[1];
}

/** The arguments of `notebooks.registerNotebookCellStatusBarItemProvider`. */
export interface NotebookCellStatusBarRegistration {
  /** The notebook type the items show in. */
  notebookType: string;
  createProvider(context: ExtensionContext): Parameters<typeof notebooks.registerNotebookCellStatusBarItemProvider>[1];
}

/** The arguments of `notebooks.createNotebookController`. */
export interface NotebookControllerRegistration {
  /** The controller's id, unique in the extension. */
  id: string;
  /** The `type` in `contributes.notebooks`. */
  notebookType: string;
  label: string;
  /** Runs the cells the user executes. */
  handler?: Parameters<typeof notebooks.createNotebookController>[3];
  /** Gets the controller, to set its supported languages or its execution handler. */
  onController?(controller: NotebookController, context: ExtensionContext): void;
}

/** The arguments of `tests.createTestController`. */
export interface TestControllerRegistration {
  id: string;
  label: string;
  /** Gets the controller, to set its resolve handler and create its run profiles. */
  onController?(controller: TestController, context: ExtensionContext): void;
}

/** The arguments of `scm.createSourceControl`. */
export interface SourceControlRegistration {
  id: string;
  label: string;
  rootUri?: Uri;
  /** Gets the source control, to create its resource groups and set its input box. */
  onSourceControl?(control: SourceControl, context: ExtensionContext): void;
}

/** The arguments of `comments.createCommentController`. */
export interface CommentControllerRegistration {
  id: string;
  label: string;
  /** Gets the controller, to set its commenting range provider and create threads. */
  onController?(controller: CommentController, context: ExtensionContext): void;
}

/** The arguments of `window.createStatusBarItem`, and what to show in it first. */
export interface StatusBarItemRegistration {
  /** The item's id, which VS Code lists in the status bar's context menu. */
  id: string;
  /** The item's name there. */
  name: string;
  alignment?: StatusBarAlignment;
  priority?: number;
  text?: string;
  tooltip?: StatusBarItem["tooltip"];
  command?: StatusBarItem["command"];
  /** Whether the item shows from the start; `true` unless `false`. */
  isShown?: boolean;
  /** Gets the item, to update it later. */
  onItem?(item: StatusBarItem, context: ExtensionContext): void;
}

/** The arguments of `window.createTextEditorDecorationType`. */
export interface DecorationTypeRegistration {
  options: DecorationRenderOptions;
  /** Gets the type, to apply it with `editor.setDecorations`. */
  onDecorationType(type: TextEditorDecorationType, context: ExtensionContext): void;
}

/** What a language server client offers, as `vscode-languageclient`'s `LanguageClient` does. */
export interface LanguageClientLike {
  start(): Promise<void>;
  stop(): Promise<void>;
}

/** A language server client, started on activation and stopped when the entrypoint is swapped out. */
export interface LanguageClientRegistration {
  createClient(context: ExtensionContext): LanguageClientLike;
}

/** The arguments of `lm.registerMcpServerDefinitionProvider`. */
export interface McpServerDefinitionRegistration {
  /** The provider's id in `contributes.mcpServerDefinitionProviders`. */
  id: string;
  createProvider(context: ExtensionContext): Parameters<typeof lm.registerMcpServerDefinitionProvider>[1];
}

/** The arguments of `lm.registerLanguageModelChatProvider`. */
export interface LanguageModelChatRegistration {
  /** The vendor in `contributes.languageModelChatProviders`. */
  vendor: string;
  createProvider(context: ExtensionContext): Parameters<typeof lm.registerLanguageModelChatProvider>[1];
}

/** An entrypoint that makes terminal output clickable. */
export function defineTerminalLinkProvider(registration: TerminalLinkRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.TERMINAL_LINK_PROVIDER
  } as const;
}

/** An entrypoint that decorates files in the explorer, the tabs and the search results. */
export function defineFileDecorationProvider(registration: FileDecorationRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.FILE_DECORATION_PROVIDER
  } as const;
}

/** An entrypoint that tells VS Code how to start a debug adapter of one type. */
export function defineDebugAdapterDescriptorFactory(registration: DebugAdapterDescriptorRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.DEBUG_ADAPTER_DESCRIPTOR_FACTORY
  } as const;
}

/** An entrypoint that supplies and resolves launch configurations of one debug type. */
export function defineDebugConfigurationProvider(registration: DebugConfigurationRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.DEBUG_CONFIGURATION_PROVIDER
  } as const;
}

/** An entrypoint that follows the messages between VS Code and a debug adapter. */
export function defineDebugAdapterTrackerFactory(registration: DebugAdapterTrackerRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.DEBUG_ADAPTER_TRACKER_FACTORY
  } as const;
}

/** An entrypoint that adds status bar items to the cells of one notebook type. */
export function defineNotebookCellStatusBarItemProvider(registration: NotebookCellStatusBarRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.NOTEBOOK_CELL_STATUS_BAR_ITEM_PROVIDER
  } as const;
}

/** An entrypoint that executes the cells of one notebook type. */
export function defineNotebookController(registration: NotebookControllerRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.NOTEBOOK_CONTROLLER
  } as const;
}

/** An entrypoint that creates one test controller. */
export function defineTestController(registration: TestControllerRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.TEST_CONTROLLER
  } as const;
}

/** An entrypoint that creates one source control. */
export function defineSourceControl(registration: SourceControlRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.SOURCE_CONTROL
  } as const;
}

/** An entrypoint that creates one comment controller. */
export function defineCommentController(registration: CommentControllerRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.COMMENT_CONTROLLER
  } as const;
}

/** An entrypoint that shows one status bar item. */
export function defineStatusBarItem(registration: StatusBarItemRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.STATUS_BAR_ITEM
  } as const;
}

/** An entrypoint that creates one text editor decoration type. */
export function defineDecorationType(registration: DecorationTypeRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.DECORATION_TYPE
  } as const;
}

/** An entrypoint that runs one language server client. */
export function defineLanguageClient(registration: LanguageClientRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.LANGUAGE_CLIENT
  } as const;
}

/** An entrypoint that offers MCP servers to the chat. */
export function defineMcpServerDefinitionProvider(registration: McpServerDefinitionRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.MCP_SERVER_DEFINITION_PROVIDER
  } as const;
}

/** An entrypoint that offers the chat the models of one vendor. */
export function defineLanguageModelChatProvider(registration: LanguageModelChatRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.LANGUAGE_MODEL_CHAT_PROVIDER
  } as const;
}

/** What a function of this module makes. */
export type PlatformEntrypoint = ReturnType<
  | typeof defineTerminalLinkProvider
  | typeof defineFileDecorationProvider
  | typeof defineDebugAdapterDescriptorFactory
  | typeof defineDebugConfigurationProvider
  | typeof defineDebugAdapterTrackerFactory
  | typeof defineNotebookCellStatusBarItemProvider
  | typeof defineNotebookController
  | typeof defineTestController
  | typeof defineSourceControl
  | typeof defineCommentController
  | typeof defineStatusBarItem
  | typeof defineDecorationType
  | typeof defineLanguageClient
  | typeof defineMcpServerDefinitionProvider
  | typeof defineLanguageModelChatProvider
>;
