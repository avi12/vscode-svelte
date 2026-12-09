// What makes two requests, from two generations, for the same resource.

import { isObject } from "#runtime/shared/zod/shapes.ts";

/**
 * A terminal's name and what it runs where: a same-named terminal of another folder or shell is another terminal.
 * @param args - `window.createTerminal`'s, in either of its forms
 */
export function terminalKey([first, shellPath, shellArgs]: unknown[]) {
  const options: Record<PropertyKey, unknown> = isObject(first)
    ? first
    : {
        name: first,
        shellPath,
        shellArgs
      };
  return JSON.stringify([
    options["name"],
    options["shellPath"],
    options["shellArgs"],
    options["cwd"],
    "pty" in options
  ]);
}
