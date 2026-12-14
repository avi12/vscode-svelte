// The entrypoints of the platform surfaces beyond providers: terminal links, decorations, debugging, notebooks,
// testing, source control, comments, the status bar and language servers. Each is the VS Code function it is named
// after; what it makes is disposed with its context, so a hot swap registers it anew
import type {
  CommentController,
  debug,
  DebugConfigurationProviderTriggerKind,
  DecorationInstanceRenderOptions,
  DecorationRenderOptions,
  Event,
  ExtensionContext,
  lm,
  MarkdownString,
  NotebookController,
  notebooks,
  Range,
  SourceControl,
  StatusBarAlignment,
  StatusBarItem,
  TestController,
  TextDocument,
  TextEditor,
  TextEditorDecorationType,
  Uri,
  window
} from "vscode";

import { EntrypointKind } from "#entrypoint/kinds.ts";
import { ALL_DOCUMENTS, type FileTargets, selectorOf } from "#entrypoint/targets.ts";

import type { defineCssProperties } from "./css-properties.ts";
import type { defineCursors } from "./cursors.ts";
import type { defineSurround } from "./surround.ts";
import type { defineSvelteCompletions } from "./svelte-completions.ts";
import type { defineSymbolDocs } from "./symbol-docs.ts";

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
  title: string;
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

/** Where a preview is drawn relative to its range. */
export const PreviewPlacement = {
  /** Before the range's first character (the default). */
  BEFORE: "before",
  /** After the range's last character. */
  AFTER: "after",
  /** On the range itself: its type's styling (background, border, gutter icon, whole line, ruler) covers it. */
  RANGE: "range"
} as const;
/** One of `PreviewPlacement`. */
export type PreviewPlacement = (typeof PreviewPlacement)[keyof typeof PreviewPlacement];

/**
 * One thing drawn inside the editor: VS Code's `DecorationOptions`, plus shorthands for the common attachments.
 * Give `image`, `color` or `text` for an attachment; with none of them, only the type's styling and the hover show.
 */
export interface EditorPreview {
  /** The text the preview belongs to; the hover covers it. */
  range: Range;
  /** Which of the registration's `types` draws it; `"default"` when not given. */
  type?: string;
  /** Where the attachment goes; `"before"` when not given. */
  placement?: PreviewPlacement;
  /** An icon file, or a `data:` URI such as an SVG made on the spot. */
  image?: Uri;
  /**
   * Other files on disk the preview was made of, such as a video the `image` is a frame of. Its `image` is one too: an
   * edit, a new file or a deletion of any of them draws the document again while an editor shows it.
   */
  dependsOn?: readonly Uri[];
  /** A CSS color, drawn as a square of it. */
  color?: string;
  /** Characters, such as an emoji or a glyph of an icon font. */
  text?: string;
  /** The font of `text`, which must be installed on the machine. */
  fontFamily?: string;
  /** Markdown, shown when the pointer rests on the range. */
  hover?: string | MarkdownString | (string | MarkdownString)[];
  /**
   * VS Code's own per-instance options; merged over what the shorthands above make, `before` and `after` too: a
   * `contentText` of the shorthand stays when only a `color` is given here.
   */
  renderOptions?: DecorationInstanceRenderOptions;
}

/** What `find` is given besides the document. */
export interface EditorPreviewsFind<State = undefined> {
  context: ExtensionContext;
  /** What `setup` made: asked for once, before the first search. */
  state: State;
  /** The editors that show the document now; their `visibleRanges` let `find` look only at what is on screen. */
  editors: readonly TextEditor[];
}

/** Drives the previews of one registration from the extension's own code. */
export interface EditorPreviewsController {
  /** The decoration types, by the names in `types` (and `"default"`), for `editor.setDecorations` of one's own. */
  readonly types: ReadonlyMap<string, TextEditorDecorationType>;
  /** Off clears every editor and stops drawing until it is on again. */
  enabled: boolean;
  /** Asks `find` again: for one document, or every visible one. */
  refresh(document?: TextDocument): void;
  /** Clears the previews: of one document, or every visible one, until the next refresh. */
  clear(document?: TextDocument): void;
  /** What `find` answers for the document now, through the same filters as a drawing. */
  previewsOf(document: TextDocument): Promise<readonly EditorPreview[]>;
}

/** What to draw inside the editors of some documents. */
export interface EditorPreviewsRegistration<State = undefined> extends FileTargets {
  /**
   * The decoration types, each VS Code's `DecorationRenderOptions` (gutter icons, whole-line backgrounds, overview
   * ruler marks, borders, light and dark variants...), by name. `"default"` is an empty one unless given.
   */
  types?: Record<string, DecorationRenderOptions>;
  /** The previews of a document. Asked again after an edit, and when the settings or the color theme change. */
  find(
    document: TextDocument,
    found: EditorPreviewsFind<State>
  ): readonly EditorPreview[] | Promise<readonly EditorPreview[]>;
  /**
   * Runs once when the registration starts, and its result is `state` of every `find`: what the extension prepares for
   * its previews, such as the TypeScript service, is made here and not by each search. A rejection is logged at each
   * search, which then shows nothing.
   */
  setup?(context: ExtensionContext): State | Promise<State>;
  /** Fires when `find` would answer differently for a reason of the extension's own. */
  onDidChange?: Event<unknown>;
  /** Whether the previews' hovers are answered; on when not given. */
  hasHover?: boolean;
  /** Whether it starts drawing; on when not given. */
  isEnabled?: boolean;
  /** Gets the controller, to refresh, clear, turn off or reach the decoration types from commands and settings. */
  onPreviews?(controller: EditorPreviewsController, context: ExtensionContext): void;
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
export function defineFileDecorations(registration: FileDecorationRegistration) {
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
export function defineStatusBarItem({ title, ...rest }: StatusBarItemRegistration) {
  return {
    ...rest,
    name: title,
    kind: EntrypointKind.STATUS_BAR_ITEM
  } as const;
}

/** An entrypoint that creates one text editor decoration type. */
export function defineDecorations(registration: DecorationTypeRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.DECORATION_TYPE
  } as const;
}

/**
 * An entrypoint that draws previews inside the editor: icons, color squares, images and hovers beside the text they
 * belong to, kept up to date as the user types.
 */
export function defineEditorPreviews<State = undefined>({
  filePatterns,
  languages,
  ...registration
}: EditorPreviewsRegistration<State>) {
  return {
    ...registration,
    selector:
      selectorOf({
        filePatterns,
        languages
      }) ?? ALL_DOCUMENTS,
    kind: EntrypointKind.EDITOR_PREVIEWS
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
  | typeof defineFileDecorations
  | typeof defineDebugAdapterDescriptorFactory
  | typeof defineDebugConfigurationProvider
  | typeof defineDebugAdapterTrackerFactory
  | typeof defineNotebookCellStatusBarItemProvider
  | typeof defineNotebookController
  | typeof defineTestController
  | typeof defineSourceControl
  | typeof defineCommentController
  | typeof defineStatusBarItem
  | typeof defineDecorations
  | typeof defineEditorPreviews
  | typeof defineSurround
  | typeof defineCssProperties
  | typeof defineSvelteCompletions
  | typeof defineSymbolDocs
  | typeof defineCursors
  | typeof defineLanguageClient
  | typeof defineMcpServerDefinitionProvider
  | typeof defineLanguageModelChatProvider
>;
