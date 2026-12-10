// How the entrypoints of the window's own UI register: text editor commands, terminals, quick picks, input boxes, output
// channels and language status items

import type * as vscodeTypes from "vscode";
import type { Terminal } from "vscode";

import type { UiEntrypoint } from "#entrypoint/registrations/ui.ts";
import { openDefinedBox } from "#runtime/live/kept/opened/defined-box.ts";
import type { Boxes, BoxKind } from "#runtime/live/kept/opened/defined-box.ts";

import type { Register as registrationsRegister } from "./registrations.ts";

type UiKind = UiEntrypoint["kind"];
type Register<Kind extends UiKind> = registrationsRegister<Kind>;

/** Sets on `target` each of `values` that is given. */
export function assignDefined({ target, values }: { target: object; values: Record<string, unknown> }) {
  Object.assign(target, Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)));
}

/**
 * A command that opens a new box each run: set up first, then shown, and disposed once hidden. Disposing the
 * registration closes the boxes still open, except while developing: a hot swap keeps them open and sets them up again.
 */
function boxCommand<Kind extends BoxKind>({
  vscode,
  command,
  kind,
  setUp
}: {
  vscode: typeof vscodeTypes;
  command: string;
  kind: Kind;
  setUp: (box: Boxes[Kind], args: unknown[]) => unknown;
}) {
  const open: Set<() => void> = new Set();
  const registration = vscode.commands.registerCommand(command, (...args: unknown[]) => {
    const { box, withdraw } = openDefinedBox({
      vscode,
      kind
    });
    open.add(withdraw);
    box.onDidHide(() => {
      open.delete(withdraw);
      box.dispose();
    });
    try {
      const result = setUp(box, args);
      box.show();
      return result;
    } catch (error) {
      open.delete(withdraw);
      box.dispose();
      throw error;
    }
  });
  return {
    dispose() {
      registration.dispose();
      for (const withdraw of open) {
        withdraw();
      }
      open.clear();
    }
  };
}

export const UI_REGISTRATIONS: { [Kind in UiKind]: Register<Kind> } = {
  textEditorCommand: ({ vscode, definition: { command, callback, thisArg } }) =>
    vscode.commands.registerTextEditorCommand(command, callback, thisArg),
  terminal({ vscode, definition: { command, createOptions, onTerminal }, context }) {
    // While developing, the live API withdraws the dispose of a hot swap and answers the next version's
    // `createTerminal` with the same open terminal, so its shell keeps running

    let terminal: Terminal | undefined;
    const registration = vscode.commands.registerCommand(command, (...args: unknown[]) => {
      // A terminal has an exit status once it is closed
      if (terminal === undefined || terminal.exitStatus !== undefined) {
        const options = createOptions?.(context, ...args);
        if (options === undefined) {
          terminal = vscode.window.createTerminal();
        } else {
          // One call per kind of options, since `createTerminal` has an overload for each
          terminal = "pty" in options ? vscode.window.createTerminal(options) : vscode.window.createTerminal(options);
        }
      }

      terminal.show();
      return onTerminal?.(terminal, context, ...args);
    });
    return {
      dispose() {
        registration.dispose();
        terminal?.dispose();
      }
    };
  },
  quickPick: ({ vscode, definition: { command, onQuickPick }, context }) =>
    boxCommand({
      vscode,
      command,
      kind: "createQuickPick",
      setUp: (box, args) => onQuickPick(box, context, ...args)
    }),
  inputBox: ({ vscode, definition: { command, onInputBox }, context }) =>
    boxCommand({
      vscode,
      command,
      kind: "createInputBox",
      setUp: (box, args) => onInputBox(box, context, ...args)
    }),
  outputChannel({ vscode, definition: { name, languageId, onChannel }, context }) {
    // An absent language id is not passed, so the name answers the same channel as a bare `createOutputChannel(name)`
    const channel =
      languageId === undefined
        ? vscode.window.createOutputChannel(name)
        : vscode.window.createOutputChannel(name, languageId);
    onChannel(channel, context);
    return channel;
  },
  logOutputChannel({ vscode, definition: { name, onChannel }, context }) {
    const channel = vscode.window.createOutputChannel(name, { log: true });
    onChannel(channel, context);
    return channel;
  },
  languageStatusItem({ vscode, definition, context }) {
    const { id, selector, name, text, detail, severity, command, busy, onItem } = definition;
    const item = vscode.languages.createLanguageStatusItem(id, selector);
    assignDefined({
      target: item,
      values: {
        name,
        text,
        detail,
        severity,
        command,
        busy
      }
    });
    onItem?.(item, context);
    return item;
  }
};
