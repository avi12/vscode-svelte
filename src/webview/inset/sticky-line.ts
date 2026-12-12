// Where a sticky inset goes for what its editor shows. No `vscode` import, so the arithmetic is testable on its own

/** How far a held inset may sit from the edge before it moves; the visible lines jitter as the inset itself moves. */
export const SLACK_LINES = 2;

/** Lines left free under an inset held at the bottom: the horizontal scroll bar lies there, and one line beside it. */
export const BOTTOM_CLEAR_LINES = 2;

/** A span of lines an editor shows, its end line included, as in `TextEditor.visibleRanges`. */
export interface ShownSpan {
  readonly start: { readonly line: number };
  readonly end: { readonly line: number };
}

/** What decides where a sticky inset goes. */
export interface StickyView {
  /** The line the inset is below when nothing holds it. */
  natural: number;
  /** The line it is below now; omit before it is shown. */
  current?: number;
  /** The inset's height in lines. */
  height: number;
  /** The height of the one below `current`, when `height` is for the one to replace it. */
  currentHeight?: number;
  /** The editor's `visibleRanges`; several when code is folded. */
  visible: readonly ShownSpan[];
  /** The document's number of lines. */
  lineCount: number;
}

/**
 * The line to put the inset below: `natural` while that is on screen, otherwise the line that holds it at the top or
 * the bottom of what the editor shows. Gives `current` back for a change too small to be worth a move.
 */
export function stickyLine({ natural, current, height, currentHeight = height, visible, lineCount }: StickyView) {
  const first = visible[0]?.start.line;
  const last = visible.at(-1)?.end.line;
  if (first === undefined || last === undefined) {
    return current ?? natural;
  }

  // Above the first line is on screen only at the very top of the document
  const top = first === 0 ? -1 : first;
  const shownLines = countShownLines(visible);
  // A shown inset has already taken its rows from the lines the editor reports
  const isShown = current !== undefined && current >= top && current <= last;
  const textRows = shownLines + (isShown ? currentHeight : 0) - height;
  // At the end of the document fewer lines show than fit, so their count says nothing about the room
  const bottom =
    last >= lineCount - 1
      ? last
      : lineAtRow({
          visible,
          row: Math.max(textRows - BOTTOM_CLEAR_LINES, 1) - 1
        });
  const isNaturalShown = natural >= top && natural <= bottom;
  if (isNaturalShown) {
    return natural;
  }

  const held = natural < top ? first : bottom;
  const isCloseEnough =
    current !== undefined &&
    current !== natural &&
    current >= first &&
    current <= bottom + 1 &&
    Math.abs(current - held) <= SLACK_LINES;
  return isCloseEnough ? current : held;
}

/** How many document lines the editor shows. */
export function countShownLines(visible: readonly ShownSpan[]) {
  return visible.reduce((sum, { start, end }) => sum + end.line - start.line + 1, 0);
}

/** The document line on the zero-based `row` of the lines shown. */
function lineAtRow({ visible, row }: { visible: readonly ShownSpan[]; row: number }) {
  let rowsLeft = row;
  for (const { start, end } of visible) {
    const rows = end.line - start.line + 1;
    if (rowsLeft < rows) {
      return start.line + rowsLeft;
    }

    rowsLeft -= rows;
  }

  return visible.at(-1)?.end.line ?? 0;
}
