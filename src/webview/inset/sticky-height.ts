// How tall a sticky inset is for what its editor shows: the code it is about gets the room first. No `vscode` import,
// so the arithmetic is testable on its own
import { countShownLines } from "./sticky-line.ts";
import type { ShownSpan } from "./sticky-line.ts";

/** Lines left free above the code. */
const TOP_MARGIN_LINES = 2;

/** The share of the editor an inset gets however long its code is. */
const MINIMUM_SHARE = 1 / 3;

/** What says how many lines an editor has room for. */
interface RoomView {
  /** The editor's `visibleRanges`. */
  visible: readonly ShownSpan[];
  /** The document's number of lines. */
  lineCount: number;
  /** The inset in the editor now; omit before it is shown. */
  shown?: {
    line: number;
    height: number;
  };
  /** What this gave last time. */
  previous?: number;
}

/**
 * How many lines tall the editor is, counting the ones the inset covers, so that the inset's own size does not change
 * the answer. At the end of the document fewer lines show than fit, so `previous` stands.
 */
export function viewportRows({ visible, lineCount, shown, previous }: RoomView) {
  const first = visible[0]?.start.line;
  const last = visible.at(-1)?.end.line;
  const isRoomUnknown = first === undefined || last === undefined || last >= lineCount - 1;
  if (isRoomUnknown) {
    return previous;
  }

  const textRows = countShownLines(visible);
  if (!shown) {
    return textRows;
  }

  const rowsWithInset = textRows + shown.height;
  const top = first === 0 ? -1 : first;
  const isWhole = shown.line >= top && shown.line < last;
  if (isWhole) {
    return rowsWithInset;
  }

  // At an edge only a part of the inset may show, so any count between the two can be right
  const isAtEdge = shown.line === last || shown.line === first - 1;
  return isAtEdge ? Math.min(Math.max(previous ?? rowsWithInset, textRows), rowsWithInset) : textRows;
}

/** The inset's height in lines: `height` at most, and `height` while the editor's `rows` are unknown. */
export function fittedHeight({ height, codeLines, rows }: { height: number; codeLines: number; rows?: number }) {
  if (rows === undefined) {
    return height;
  }

  const left = rows - codeLines - TOP_MARGIN_LINES;
  return Math.min(height, Math.max(left, Math.ceil(rows * MINIMUM_SHARE)));
}
