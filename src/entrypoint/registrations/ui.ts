// The entrypoints of the window's own UI: text editor commands, terminals, quick picks, input boxes, output channels and
// language status items. Nothing here opens UI on activation that the user did not ask for: what takes focus waits for
// its command
import type {
  commands,
  ExtensionContext,
  ExtensionTerminalOptions,
  InputBox,
  languages,
  LanguageStatusItem,
  LogOutputChannel,
  OutputChannel,
  Pseudoterminal,
  QuickPick,
  QuickPickItem,
  Terminal,
  TerminalDimensions,
  TerminalOptions
} from "vscode";

import { EntrypointKind } from "#entrypoint/kinds.ts";

/** The arguments of `commands.registerTextEditorCommand`. */
export interface TextEditorCommandRegistration {
  /** The command's identifier, as `contributes.commands` names it. */
  command: string;
  callback: Parameters<typeof commands.registerTextEditorCommand>[1];
  thisArg?: unknown;
}

/**
 * A pseudoterminal whose process outlives a hot swap. When the new code creates the same terminal again and both have
 * the same `handoffVersion`, the old one's `handoff` and the new one's `adopt` run instead of `close` and `open`.
 */
export interface HandoffPseudoterminal<State = unknown> extends Pseudoterminal {
  /** The shape of `State`; change it when the shape changes. */
  handoffVersion: number;
  /** Detaches every listener from what is running, and returns it without ending it. */
  handoff(): State;
  /**
   * Takes over what `handoff` returned, in place of `open`. One that throws must leave nothing attached: the old
   * pseudoterminal then gets the state back through its own `adopt` and is closed, and this one is opened.
   */
  adopt(state: State, dimensions: TerminalDimensions | undefined): void;
}

/** A command that shows one terminal, made with `window.createTerminal` and reused until it is closed; a hot swap leaves it open. */
export interface TerminalRegistration {
  /** The command that shows the terminal, as `contributes.commands` names it. */
  command: string;
  /** What to make the terminal with, asked for each new one. */
  createOptions?(context: ExtensionContext, ...args: unknown[]): TerminalOptions | ExtensionTerminalOptions;
  /** Gets the shown terminal on every run of the command, to send it text. */
  onTerminal?(terminal: Terminal, context: ExtensionContext, ...args: unknown[]): unknown;
}

/**
 * A command that opens a quick pick, made with `window.createQuickPick` and disposed once it hides. One open during a hot
 * swap opens again with its value and rows, set up by the new code.
 */
export interface QuickPickRegistration<Item extends QuickPickItem> {
  /** The command that opens it, as `contributes.commands` names it. */
  command: string;
  /** Fills the quick pick and listens to it, before it shows; gets the command's arguments. */
  onQuickPick(quickPick: QuickPick<Item>, context: ExtensionContext, ...args: unknown[]): unknown;
}

/**
 * A command that opens an input box, made with `window.createInputBox` and disposed once it hides. One open during a hot
 * swap opens again with its value, set up by the new code.
 */
export interface InputBoxRegistration {
  /** The command that opens it, as `contributes.commands` names it. */
  command: string;
  /** Sets up the input box and listens to it, before it shows; gets the command's arguments. */
  onInputBox(inputBox: InputBox, context: ExtensionContext, ...args: unknown[]): unknown;
}

/** The arguments of `window.createOutputChannel`. */
export interface OutputChannelRegistration {
  name: string;
  languageId?: string;
  /** Gets the channel, to write to it. */
  onChannel(channel: OutputChannel, context: ExtensionContext): void;
}

/** The arguments of `window.createOutputChannel` with `{ log: true }`. */
export interface LogOutputChannelRegistration {
  name: string;
  /** Gets the channel, to log to it. */
  onChannel(channel: LogOutputChannel, context: ExtensionContext): void;
}

/** The arguments of `languages.createLanguageStatusItem`, and what to show in it first. */
export interface LanguageStatusItemRegistration extends Partial<
  Pick<LanguageStatusItem, "name" | "text" | "detail" | "severity" | "command" | "busy">
> {
  /** The item's id, unique in the extension. */
  id: string;
  selector: Parameters<typeof languages.createLanguageStatusItem>[1];
  /** Gets the item, to update it later. */
  onItem?(item: LanguageStatusItem, context: ExtensionContext): void;
}

/** What {@link defineTextEditorCommand} takes. */
export interface TextEditorCommandOptions extends Omit<TextEditorCommandRegistration, "command" | "callback"> {
  /** The command's identifier, as `contributes.commands` names it. */
  id: string;
  /** Runs when the command does, with the active text editor. */
  run: TextEditorCommandRegistration["callback"];
}

/** An entrypoint that registers one command over the active text editor. */
export function defineTextEditorCommand({ id, run, ...rest }: TextEditorCommandOptions) {
  return {
    ...rest,
    command: id,
    callback: run,
    kind: EntrypointKind.TEXT_EDITOR_COMMAND
  } as const;
}

/** An entrypoint whose command shows one terminal. */
export function defineTerminal(registration: TerminalRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.TERMINAL
  } as const;
}

/** An entrypoint whose command opens a quick pick. */
export function defineQuickPick<Item extends QuickPickItem = QuickPickItem>(registration: QuickPickRegistration<Item>) {
  return {
    ...registration,
    kind: EntrypointKind.QUICK_PICK
  } as const;
}

/** An entrypoint whose command opens an input box. */
export function defineInputBox(registration: InputBoxRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.INPUT_BOX
  } as const;
}

/** An entrypoint that creates one output channel. */
export function defineOutputChannel(registration: OutputChannelRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.OUTPUT_CHANNEL
  } as const;
}

/** An entrypoint that creates one log output channel, which has levels and timestamps. */
export function defineLogOutputChannel(registration: LogOutputChannelRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.LOG_OUTPUT_CHANNEL
  } as const;
}

/** An entrypoint that shows one item in the language status of the matching documents. */
export function defineLanguageStatusItem(registration: LanguageStatusItemRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.LANGUAGE_STATUS_ITEM
  } as const;
}

/** What a function of this module makes. */
export type UiEntrypoint = ReturnType<
  | typeof defineTextEditorCommand
  | typeof defineTerminal
  | typeof defineQuickPick<QuickPickItem>
  | typeof defineInputBox
  | typeof defineOutputChannel
  | typeof defineLogOutputChannel
  | typeof defineLanguageStatusItem
>;
