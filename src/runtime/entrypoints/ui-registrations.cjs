// @ts-check
// How the entrypoints of the window's own UI register: text editor commands, terminals, quick picks, input boxes, output
// channels and language status items
"use strict";
const { openDefinedBox } = require("../live/kept/opened/defined-box.cjs");

/** @typedef {import("../../entrypoint/ui-registrations.ts").UiEntrypoint["kind"]} UiKind */
/**
 * @template {UiKind} K
 * @typedef {import("./registrations.cjs").Register<K>} Register
 */

/**
 * Sets on `target` each of `values` that is given.
 * @param {{ target: object, values: Record<string, unknown> }} parts
 */
function assignDefined({ target, values }) {
  Object.assign(target, Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)));
}

/**
 * A command that opens a new box each run: set up first, then shown, and disposed once hidden. Disposing the
 * registration closes the boxes still open, except while developing: a hot swap keeps them open and sets them up again.
 * @param {object} parts
 * @param {typeof import("vscode")} parts.vscode
 * @param {string} parts.command
 * @param {import("../live/kept/opened/defined-box.cjs").BoxKind} parts.kind
 * @param {(box: any, args: unknown[]) => unknown} parts.setUp
 */
function boxCommand({ vscode, command, kind, setUp }) {
  /** @type {Set<() => void>} */
  const open = new Set();
  const registration = vscode.commands.registerCommand(command, (/** @type {unknown[]} */ ...args) => {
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

/** @type {{ [K in UiKind]: Register<K> }} */
const UI_REGISTRATIONS = {
  textEditorCommand: ({ vscode, definition: { command, callback, thisArg } }) =>
    vscode.commands.registerTextEditorCommand(command, callback, thisArg),
  terminal({ vscode, definition: { command, createOptions, onTerminal }, context }) {
    // While developing, the live API withdraws the dispose of a hot swap and answers the next version's
    // `createTerminal` with the same open terminal, so its shell keeps running
    /** @type {import("vscode").Terminal | undefined} */
    let terminal;
    const registration = vscode.commands.registerCommand(command, (/** @type {unknown[]} */ ...args) => {
      // A terminal has an exit status once it is closed
      if (terminal === undefined || terminal.exitStatus !== undefined) {
        const options = /** @type {import("vscode").TerminalOptions | undefined} */ (createOptions?.(context, ...args));
        terminal = vscode.window.createTerminal(/** @type {import("vscode").TerminalOptions} */ (options));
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
      setUp: (quickPick, args) => onQuickPick(quickPick, context, ...args)
    }),
  inputBox: ({ vscode, definition: { command, onInputBox }, context }) =>
    boxCommand({
      vscode,
      command,
      kind: "createInputBox",
      setUp: (inputBox, args) => onInputBox(inputBox, context, ...args)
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

module.exports = {
  assignDefined,
  UI_REGISTRATIONS
};
