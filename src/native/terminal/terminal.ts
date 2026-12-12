// Terminals from plain data, found again by name: VS Code owns a terminal, so one opened by older code keeps running
// through a hot swap and the new code takes it with `findTerminal` or `createTerminal` of the same name
import * as vscode from "vscode";
import { env, TerminalLocation, UIKind, Uri, window, workspace } from "vscode";
import type { Terminal, TerminalOptions } from "vscode";
import * as z from "zod";

import type { Icon } from "#entrypoint/icons/icon.ts";
import { iconThemeIcon, iconUri, isIcon } from "#runtime/shared/icons/icon.ts";

import { bracketed, defaultReferenceFormat, spanOf } from "./reference.ts";
import type { ReferenceFormat } from "./reference.ts";

/** Where a new terminal opens. */
export const TerminalPlace = {
  PANEL: "panel",
  EDITOR: "editor"
} as const;

/** One of {@link TerminalPlace}'s values. */
export type TerminalPlace = (typeof TerminalPlace)[keyof typeof TerminalPlace];

const LOCATIONS = {
  [TerminalPlace.PANEL]: TerminalLocation.Panel,
  [TerminalPlace.EDITOR]: TerminalLocation.Editor
} as const;

/** What {@link createTerminal} opens; checked at the call, since plugins pass it from settings too. */
const terminalSpecSchema = z.strictObject({
  /** The terminal's title, and the key that finds it again. */
  name: z.string().min(1),
  /** The program the terminal runs instead of the default shell, such as `claude`. */
  command: z.string().min(1).optional(),
  args: z.array(z.string()).optional(),
  cwd: z.string().optional(),
  env: z.record(z.string(), z.string()).optional(),
  /** The tab's icon, as the gutter and title bar take it: `"$(sparkle)"`, `{ svg }`, an absolute path. */
  icon: z.custom<Icon>(isIcon).optional(),
  place: z.enum(TerminalPlace).optional()
});

/** What {@link createTerminal} opens. */
export type TerminalSpec = z.input<typeof terminalSpecSchema>;

/** How {@link TerminalHandle.sendText} sends. */
const sendOptionsSchema = z.strictObject({
  /** Presses Enter after the text; default `true`, as VS Code's. */
  shouldExecute: z.boolean().default(true),
  /** Wraps the text as a bracketed paste, so a TUI such as `claude` takes it as one paste. */
  isBracketedPaste: z.boolean().default(false)
});

/** How {@link TerminalHandle.sendText} sends. */
export type SendOptions = z.input<typeof sendOptionsSchema>;

/** A terminal, wrapped. */
export interface TerminalHandle {
  readonly name: string;
  /** VS Code's own terminal, for what this handle does not cover. */
  readonly terminal: Terminal;
  /** Whether a terminal of this name already ran, so nothing new was started. */
  readonly isReused: boolean;
  /** Shows the terminal; `shouldKeepFocus` leaves the focus in the editor. */
  show(options?: { shouldKeepFocus?: boolean }): void;
  sendText(text: string, options?: SendOptions): void;
  /** Calls `listener` with the exit code once the terminal closes; the code is `undefined` when the user closed it. */
  onExit(listener: (code: number | undefined) => void): { dispose(): void };
  dispose(): void;
}

/** Thrown where VS Code has no terminal process: in a browser (vscode.dev, github.dev). */
export class TerminalUnavailableError extends Error {
  constructor() {
    super("Terminals need VS Code on the desktop: vscode.dev and github.dev run no processes");
    this.name = "TerminalUnavailableError";
  }
}

/** Whether VS Code can run a terminal process here. */
export function isTerminalAvailable() {
  return env.uiKind !== UIKind.Web;
}

function wrap({ terminal, isReused }: { terminal: Terminal; isReused: boolean }) {
  const handle: TerminalHandle = {
    name: terminal.name,
    terminal,
    isReused,
    show: ({ shouldKeepFocus = false } = {}) => terminal.show(shouldKeepFocus),
    sendText(text, options = {}) {
      const { shouldExecute, isBracketedPaste } = sendOptionsSchema.parse(options);
      terminal.sendText(isBracketedPaste ? bracketed(text) : text, shouldExecute);
    },
    onExit: listener =>
      window.onDidCloseTerminal(closed => {
        if (closed === terminal) {
          listener(closed.exitStatus?.code);
        }
      }),
    dispose: () => terminal.dispose()
  };
  return handle;
}

/**
 * The running terminal called `name`, whoever opened it, or `undefined`.
 *
 * @example
 * const agent = findTerminal("Agent");
 * agent?.sendText(selectionReference() ?? "", { shouldExecute: false });
 */
export function findTerminal(name: string) {
  const terminal = window.terminals.find(open => open.name === name && open.exitStatus === undefined);
  return terminal
    ? wrap({
        terminal,
        isReused: true
      })
    : undefined;
}

/** A tab draws a codicon or an image; there is no extension folder here, so a relative image path is the root's. */
function iconPathOf(icon: Icon) {
  return (
    iconThemeIcon({
      vscode,
      icon
    }) ??
    iconUri({
      vscode,
      icon,
      extensionUri: Uri.file("/")
    })
  );
}

function optionsOf({ name, command, args, cwd, env: variables, icon, place }: z.output<typeof terminalSpecSchema>) {
  const iconPath = icon === undefined ? undefined : iconPathOf(icon);
  const options: TerminalOptions = {
    name,
    ...(command === undefined
      ? {}
      : {
          shellPath: command,
          shellArgs: args ?? []
        }),
    ...(cwd === undefined ? {} : { cwd }),
    ...(variables === undefined ? {} : { env: variables }),
    ...(iconPath === undefined ? {} : { iconPath }),
    ...(place === undefined ? {} : { location: LOCATIONS[place] })
  };
  return options;
}

/**
 * Opens a terminal, or takes the running one of the same name, so running it twice or after a hot swap starts nothing
 * new. Throws {@link TerminalUnavailableError} in a browser.
 *
 * @example
 * const agent = createTerminal({ name: "Agent", command: "claude", icon: "$(sparkle)" });
 * agent.show();
 */
export function createTerminal(spec: TerminalSpec) {
  if (!isTerminalAvailable()) {
    throw new TerminalUnavailableError();
  }

  const parsed = terminalSpecSchema.parse(spec);
  return (
    findTerminal(parsed.name) ??
    wrap({
      terminal: window.createTerminal(optionsOf(parsed)),
      isReused: false
    })
  );
}

/**
 * The active editor's selected text, or `undefined` when nothing is selected.
 *
 * @example
 * const text = selectionText();
 * if (text) agent.sendText(text, { isBracketedPaste: true, shouldExecute: false });
 */
export function selectionText() {
  const editor = window.activeTextEditor;
  if (!editor || editor.selection.isEmpty) {
    return undefined;
  }

  return editor.document.getText(editor.selection);
}

/**
 * The active editor's selection as a reference, `@src/app.ts#L10-20` unless `format` says otherwise; `undefined`
 * without an editor.
 *
 * @example
 * const reference = selectionReference();
 * if (reference) agent.sendText(`${reference} `, { shouldExecute: false });
 */
export function selectionReference({ format = defaultReferenceFormat }: { format?: ReferenceFormat } = {}) {
  const editor = window.activeTextEditor;
  if (!editor) {
    return undefined;
  }

  const { start, end } = editor.selection;
  return format(
    spanOf({
      path: workspace.asRelativePath(editor.document.uri, false),
      start,
      end
    })
  );
}
