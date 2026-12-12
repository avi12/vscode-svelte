// A selection as a reference an agent's prompt understands (`@src/app.ts#L10-20`). Pure: no VS Code here

/** The lines of a file that a reference names, 1-based and inclusive. */
export interface SelectionSpan {
  /** The file's path relative to its workspace folder, with `/` separators. */
  path: string;
  startLine: number;
  endLine: number;
}

/** Turns a {@link SelectionSpan} into the text sent to the terminal. */
export type ReferenceFormat = (span: SelectionSpan) => string;

/**
 * The Claude Code form: `@path#L10-20`, or `@path#L10` for one line.
 *
 * @example
 * defaultReferenceFormat({ path: "src/a.ts", startLine: 3, endLine: 3 }); // "@src/a.ts#L3"
 * defaultReferenceFormat({ path: "src/a.ts", startLine: 3, endLine: 9 }); // "@src/a.ts#L3-9"
 */
export function defaultReferenceFormat({ path, startLine, endLine }: SelectionSpan) {
  return startLine === endLine ? `@${path}#L${startLine}` : `@${path}#L${startLine}-${endLine}`;
}

/**
 * The 1-based span of a selection given in VS Code's 0-based positions. A selection that ends at the start of a line
 * (a whole-line selection) does not count that line.
 */
export function spanOf({
  path,
  start,
  end
}: {
  path: string;
  start: {
    line: number;
    character: number;
  };
  end: {
    line: number;
    character: number;
  };
}) {
  const span: SelectionSpan = {
    path: path.replaceAll("\\", "/"),
    startLine: start.line + 1,
    endLine:
      (isWholeLineEnd({
        start,
        end
      })
        ? end.line - 1
        : end.line) + 1
  };
  return span;
}

function isWholeLineEnd({
  start,
  end
}: {
  start: { line: number };
  end: {
    line: number;
    character: number;
  };
}) {
  return end.line > start.line && end.character === 0;
}

/** The bytes that wrap a bracketed paste, so a TUI takes the text as pasted rather than typed. */
const PASTE = {
  START: "\u001B[200~",
  END: "\u001B[201~"
} as const;

/** `text` wrapped as a bracketed paste. */
export function bracketed(text: string) {
  return `${PASTE.START}${text}${PASTE.END}`;
}
