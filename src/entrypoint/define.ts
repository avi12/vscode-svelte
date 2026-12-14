import type {
  CancellationToken,
  commands,
  CustomDocument,
  CustomDocumentEditEvent,
  CustomEditorProvider,
  CustomReadonlyEditorProvider,
  CustomTextEditorProvider,
  ExtensionContext,
  Uri,
  WebviewPanelOptions,
  window
} from "vscode";

import type { EditorContribution } from "./declared/editors.ts";
import type { CommandIcon, Menus } from "./declared/menus.ts";
import type { SettingsEntrypoint } from "./declared/settings.ts";
import type { defineViewContainer, View } from "./declared/views.ts";
import type { GutterEntrypoint } from "./gutter/index.ts";
import { EntrypointKind } from "./kinds.ts";
import type { RegistrationEntrypoint } from "./registrations/core.ts";
import type { defineWorkspaceSymbolProvider, LanguageFeatureEntrypoint } from "./registrations/language-features.ts";
import type { ListenerEntrypoint } from "./registrations/listeners.ts";
import type { PlatformEntrypoint } from "./registrations/platform.ts";
import type { UiEntrypoint } from "./registrations/ui.ts";
import type { defineRequest } from "./requests.ts";
import { manifestKeybinding } from "./shortcut.ts";
import type { defineTitleBarAction } from "./title-bar/title-bar.ts";

export { EntrypointKind } from "./kinds.ts";
export * from "./registrations/language-features.ts";
export * from "./registrations/listeners.ts";
export * from "./registrations/platform.ts";
export * from "./registrations/cursors.ts";
export * from "./registrations/css-properties.ts";
export * from "./registrations/shared.ts";
export * from "./registrations/surround.ts";
export * from "./registrations/svelte-completions.ts";
export * from "./gutter/index.ts";
export * from "./registrations/symbol-docs.ts";
export * from "./registrations/core.ts";
export * from "./requests.ts";
export * from "./declared/editors.ts";
export * from "./declared/menus.ts";
export * from "./declared/settings.ts";
export * from "./declared/views.ts";
export { swapMemory } from "./swap-memory.ts";
export * from "./registrations/ui.ts";
export * from "./title-bar/title-bar.ts";

/** The arguments of `commands.registerCommand`. */
export interface Command {
  /** The command's identifier, as `contributes.commands` names it. */
  command: string;
  callback: Parameters<typeof commands.registerCommand>[1];
  thisArg?: unknown;
  /** The name in the Command Palette; `build` and `dev` write it into `contributes.commands`. */
  title?: string;
  /** What the Command Palette puts before the title. */
  category?: string;
  /** A shortcut, written into `contributes.keybindings`: a key, such as `ctrl+alt+g`, or each platform's and when. */
  keybinding?: string | Keybinding;
  /** Its icon, which a title-bar menu shows in place of the title; written into `contributes.commands`. */
  icon?: CommandIcon;
  /** Where it shows, by menu id, written into `contributes.menus`. */
  menus?: Menus;
}

/** One shortcut, as `contributes.keybindings` takes it. */
export interface Keybinding {
  key: string;
  mac?: string | undefined;
  linux?: string | undefined;
  win?: string | undefined;
  when?: string | undefined;
}

/** The arguments of `window.registerWebviewViewProvider`. */
export interface WebviewViewRegistration {
  /** The view's id in `contributes.views`. */
  viewId: string;
  /** Creates the provider on activation. */
  createProvider(context: ExtensionContext): Parameters<typeof window.registerWebviewViewProvider>[1];
  options?: Parameters<typeof window.registerWebviewViewProvider>[2];
  /** The view's entry, written into `contributes.views` under its container. */
  view?: View;
}

/** The arguments of `window.registerCustomEditorProvider`. */
export interface CustomEditorRegistration {
  /** The editor's `viewType` in `contributes.customEditors`. */
  viewType: string;
  /** Its `contributes.customEditors` entry, which `build` and `dev` then write. */
  editor?: EditorContribution;
  /** Creates the provider on activation. */
  createProvider(context: ExtensionContext): Parameters<typeof window.registerCustomEditorProvider>[1];
  options?: Parameters<typeof window.registerCustomEditorProvider>[2];
}

/** The extension's own start and stop, in which every VS Code API is used as documented. */
export interface BackgroundOptions {
  /**
   * Called on activation with this entrypoint's `ExtensionContext`; what goes into `context.subscriptions` is disposed
   * with it. A returned object's properties join the extension's `exports`.
   */
  main(context: ExtensionContext): unknown;
  /** Called before the subscriptions are disposed; may return a `Thenable`. */
  onStop?(): unknown;
}

/**
 * An entrypoint with its own `main` and `onStop`, in which every VS Code API is used as documented.
 *
 * @example
 * export default defineBackground({ main: context => context.subscriptions.push(window.setStatusBarMessage("Hi")) });
 */
export function defineBackground({ main, onStop }: BackgroundOptions) {
  return {
    activate: main,
    ...(onStop !== undefined && {
      deactivate: onStop
    }),
    kind: EntrypointKind.EXTENSION
  } as const;
}

/** What {@link defineCommand} takes: the arguments of `commands.registerCommand` and what `build` writes into the manifest. */
export interface CommandOptions extends Omit<Command, "command" | "callback" | "keybinding"> {
  /** The command's identifier, as `contributes.commands` names it. */
  id: string;
  /** Runs when the command does. */
  run: Command["callback"];
  /** A shortcut, written into `contributes.keybindings`: `Ctrl+Alt+G`, or each platform's and when. */
  shortcut?: string | Keybinding;
}

/**
 * An entrypoint that registers one command.
 *
 * @example
 * export default defineCommand({ id: "hello.greet", title: "Greet", shortcut: "Ctrl+Alt+G", run: () => {} });
 */
export function defineCommand({ id, run, shortcut, ...rest }: CommandOptions) {
  return {
    ...rest,
    command: id,
    callback: run,
    ...(shortcut !== undefined && {
      keybinding: manifestKeybinding(shortcut)
    }),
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

/** An edit that is data, so that code other than the one which made it can undo and redo it. */
export interface HandoffEditEvent<
  Document extends CustomDocument = CustomDocument,
  Edit = unknown
> extends CustomDocumentEditEvent<Document> {
  edit: Edit;
}

/**
 * An editable provider whose documents move to new code on a hot swap with their unsaved changes and undo history.
 * That needs the same `handoffVersion` in the old and new provider, and an `edit` on every edit the document fired;
 * otherwise the document keeps the old code until closed.
 */
export interface HandoffCustomEditorProvider<
  Document extends CustomDocument = CustomDocument,
  State = unknown,
  Edit = unknown
> extends CustomEditorProvider<Document> {
  /** The shape of `State` and `Edit`; change it when either changes. */
  handoffVersion: number;
  /** The document's unsaved state as data, changing nothing: the document is disposed only once it is adopted. */
  handoff(document: Document): State;
  /** Makes this code's document from what `handoff` returned, in place of `openCustomDocument`. */
  adopt(uri: Uri, state: State, token: CancellationToken): Document | Thenable<Document>;
  /** Undoes an edit of a document that was adopted. */
  undoEdit(document: Document, edit: Edit): void | Thenable<void>;
  /** Redoes an edit of a document that was adopted. */
  redoEdit(document: Document, edit: Edit): void | Thenable<void>;
}

/** The arguments of `window.registerCustomEditorProvider` for an editor over a text document the editor owns. */
export interface CustomTextEditorRegistration {
  /** The editor's `viewType` in `contributes.customEditors`. */
  viewType: string;
  /** Its `contributes.customEditors` entry, which `build` and `dev` then write. */
  editor?: EditorContribution;
  createProvider(context: ExtensionContext): CustomTextEditorProvider;
  options?: {
    readonly webviewOptions?: WebviewPanelOptions;
    readonly supportsMultipleEditorsPerDocument?: boolean;
  };
}

/** The arguments of `window.registerCustomEditorProvider` for a viewer of a file that is never edited. */
export interface CustomReadonlyEditorRegistration {
  /** The editor's `viewType` in `contributes.customEditors`. */
  viewType: string;
  /** Its `contributes.customEditors` entry, which `build` and `dev` then write. */
  editor?: EditorContribution;
  createProvider(context: ExtensionContext): CustomReadonlyEditorProvider;
  options?: {
    readonly webviewOptions?: WebviewPanelOptions;
    readonly supportsMultipleEditorsPerDocument?: boolean;
  };
}

/** An entrypoint for an editor over VS Code's own text document: it saves, undoes and reverts by itself. */
export function defineCustomTextEditorProvider(registration: CustomTextEditorRegistration) {
  return defineCustomEditorProvider(registration);
}

/** An entrypoint for a viewer of binary or generated files, which has no edits to save. */
export function defineCustomReadonlyEditorProvider(registration: CustomReadonlyEditorRegistration) {
  return defineCustomEditorProvider(registration);
}

/** What an entrypoint file exports by default. */
export type Entrypoint =
  | ReturnType<
      | typeof defineBackground
      | typeof defineCommand
      | typeof defineWebviewViewProvider
      | typeof defineCustomEditorProvider
    >
  | RegistrationEntrypoint
  | PlatformEntrypoint
  | GutterEntrypoint
  | UiEntrypoint
  | ListenerEntrypoint
  | LanguageFeatureEntrypoint
  | ReturnType<typeof defineWorkspaceSymbolProvider>
  | ReturnType<typeof defineRequest>
  | ReturnType<typeof defineViewContainer>
  | ReturnType<typeof defineTitleBarAction>
  | SettingsEntrypoint;
