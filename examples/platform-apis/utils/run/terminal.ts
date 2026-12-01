import { commands, EventEmitter, window } from "vscode";
import type { Pseudoterminal } from "vscode";

import { answerFor } from "@/utils/checks/checks.ts";
import { COMMAND } from "@/utils/ids.ts";

const PROMPT = "check> ";
const ENTER = "\r";
const BACKSPACE = "\u007F";
/** Moves left, blanks the character and moves left again. */
const ERASE = "\b \b";

/** A terminal the extension itself runs: each line typed into it is evaluated as a check. */
function createCheckShell() {
  const written = new EventEmitter<string>();
  let line = "";

  function type(character: string) {
    if (character === ENTER) {
      written.fire(`\r\n${answerFor(line)}\r\n${PROMPT}`);
      line = "";
      return;
    }

    if (character === BACKSPACE) {
      written.fire(line === "" ? "" : ERASE);
      line = line.slice(0, -1);
      return;
    }

    line += character;
    written.fire(character);
  }

  return {
    onDidWrite: written.event,
    open: () => written.fire(`Type a check, such as 2 + 3 = 5\r\n${PROMPT}`),
    close: () => written.dispose(),
    // Pasted text arrives in one piece
    handleInput(data: string) {
      for (const character of data) {
        type(character);
      }
    }
  } satisfies Pseudoterminal;
}

/** The command that opens a check terminal. A host swap closes the terminals this code opened. */
export function registerCheckTerminal() {
  return commands.registerCommand(COMMAND.OPEN_TERMINAL, () => {
    window
      .createTerminal({
        name: "Checks",
        pty: createCheckShell()
      })
      .show();
  });
}
