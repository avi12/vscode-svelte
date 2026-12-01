import type { commands, ExtensionContext, window } from "vscode";

export { swapMemory } from "./swap-memory.ts";

/** The entrypoint kinds, each named after what VS Code's API registers. */
export const EntrypointKind = {
  EXTENSION: "extension",
  COMMAND: "command",
  WEBVIEW_VIEW_PROVIDER: "webviewViewProvider",
  CUSTOM_EDITOR_PROVIDER: "customEditorProvider"
} as const;

/** VS Code's extension entry contract. */
export interface Extension {
  /**
   * Called on activation with this entrypoint's `ExtensionContext`; what goes into `context.subscriptions` is
   * disposed with it. A returned object's properties join the extension's `exports`.
   */
  activate(context: ExtensionContext): unknown;
  /** Called before the subscriptions are disposed; may return a `Thenable`. */
  deactivate?(): unknown;
}

/** The arguments of `commands.registerCommand`. */
export interface Command {
  /** The command's identifier, as `contributes.commands` names it. */
  command: string;
  callback: Parameters<typeof commands.registerCommand>[1];
  thisArg?: unknown;
}

/** The arguments of `window.registerWebviewViewProvider`. */
export interface WebviewViewRegistration {
  /** The view's id in `contributes.views`. */
  viewId: string;
  /** Creates the provider on activation. */
  createProvider(context: ExtensionContext): Parameters<typeof window.registerWebviewViewProvider>[1];
  options?: Parameters<typeof window.registerWebviewViewProvider>[2];
}

/** The arguments of `window.registerCustomEditorProvider`. */
export interface CustomEditorRegistration {
  /** The editor's `viewType` in `contributes.customEditors`. */
  viewType: string;
  /** Creates the provider on activation. */
  createProvider(context: ExtensionContext): Parameters<typeof window.registerCustomEditorProvider>[1];
  options?: Parameters<typeof window.registerCustomEditorProvider>[2];
}

/** An entrypoint with its own `activate` and `deactivate`, in which every VS Code API is used as documented. */
export function defineExtension(extension: Extension) {
  return {
    ...extension,
    kind: EntrypointKind.EXTENSION
  } as const;
}

/** An entrypoint that registers one command. */
export function defineCommand(command: Command) {
  return {
    ...command,
    kind: EntrypointKind.COMMAND
  } as const;
}

/** An entrypoint that registers one webview view provider. */
export function defineWebviewViewProvider(registration: WebviewViewRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.WEBVIEW_VIEW_PROVIDER
  } as const;
}

/** An entrypoint that registers one custom editor provider. */
export function defineCustomEditorProvider(registration: CustomEditorRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.CUSTOM_EDITOR_PROVIDER
  } as const;
}

/** What an entrypoint file exports by default. */
export type Entrypoint = ReturnType<
  typeof defineExtension | typeof defineCommand | typeof defineWebviewViewProvider | typeof defineCustomEditorProvider
>;
