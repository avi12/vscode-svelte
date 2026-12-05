// @ts-check
// What makes two requests, from two generations, for the same resource.
"use strict";

/**
 * A terminal's name and what it runs where: a same-named terminal of another folder or shell is another terminal.
 * @param {unknown[]} args  `window.createTerminal`'s, in either of its forms
 */
function terminalKey([first, shellPath, shellArgs]) {
  const isOptions = typeof first === "object" && first !== null;
  const options = /** @type {Partial<import("vscode").TerminalOptions & import("vscode").ExtensionTerminalOptions>} */ (
    isOptions
      ? first
      : {
          name: first,
          shellPath,
          shellArgs
        }
  );
  return JSON.stringify([options.name, options.shellPath, options.shellArgs, options.cwd, "pty" in options]);
}

module.exports = { terminalKey };
