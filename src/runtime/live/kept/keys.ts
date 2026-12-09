// What makes two requests, from two generations, for the same resource.

/**
 * A terminal's name and what it runs where: a same-named terminal of another folder or shell is another terminal.
 * @param args - `window.createTerminal`'s, in either of its forms
 */
import type { TerminalOptions, ExtensionTerminalOptions } from "vscode";

export function terminalKey([first, shellPath, shellArgs]: unknown[]) {
  const isOptions = typeof first === "object" && first !== null;
  const options = (
    isOptions
      ? first
      : {
          name: first,
          shellPath,
          shellArgs
        }
  ) as Partial<TerminalOptions & ExtensionTerminalOptions>;
  return JSON.stringify([options.name, options.shellPath, options.shellArgs, options.cwd, "pty" in options]);
}
