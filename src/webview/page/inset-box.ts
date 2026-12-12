// Which part of an inset's page to lay the document out in. No DOM here, so the arithmetic is testable on its own
import type { InsetShell } from "#webview/shell/inset-shell.ts";

/** VS Code's `EditorLayoutInfo` numbers: the vertical scroll bar and the gap beside the minimap, in pixels. */
const SCROLLBAR_PIXELS = 14;
const MINIMAP_GUTTER_PIXELS = 8;

/** A part of the page, in its own pixels. */
export interface Span {
  readonly left: number;
  readonly right: number;
}

/** What decides the box. */
interface View {
  /** The parts of the page the browser reports as on screen. */
  spans: readonly Span[];
  pageWidth: number;
  shell: InsetShell;
}

/**
 * Where the document goes: over what is on screen, short of the scroll bar and the minimap where they lie over the
 * page. Undefined while nothing is on screen.
 */
export function visibleBox({ spans, pageWidth, shell }: View) {
  if (spans.length === 0) {
    return undefined;
  }

  const left = Math.min(...spans.map(span => span.left));
  const right = Math.max(...spans.map(span => span.right));
  // A page that ends on screen ends where the code's area does; one that goes on runs under what is right of the code
  const isPageEndShown = right >= pageWidth - 1;
  const covered = isPageEndShown
    ? 0
    : coveredPixels({
        width: right - left,
        shell
      });
  return {
    left: Math.floor(left),
    width: Math.floor(right - left - covered)
  };
}

/** How much of the editor's right side lies over the page: the scroll bar, and the minimap as VS Code sizes it. */
function coveredPixels({ width, shell: { minimap, characterWidth } }: { width: number; shell: InsetShell }) {
  if (!minimap) {
    return SCROLLBAR_PIXELS;
  }

  const shared = ((width - SCROLLBAR_PIXELS) * minimap.scale) / (characterWidth + minimap.scale);
  return SCROLLBAR_PIXELS + MINIMAP_GUTTER_PIXELS + Math.min(shared, minimap.maxColumn * minimap.scale);
}
