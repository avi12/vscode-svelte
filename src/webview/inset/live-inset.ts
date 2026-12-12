// An inset that moves: to other lines on request, and with the scrolling when it is sticky. VS Code cannot move or
// resize an inset, so a change opens a new one, hands it the old page's state and a picture of it to show while it
// loads, and disposes the old one only once the new one shows something; the caller holds one `LivePageInset` throughout
import { commands, EventEmitter, window } from "vscode";
import type { TextEditor } from "vscode";

import { askHandover, whenShown } from "./handover.ts";
import type { Handover } from "./handover.ts";
import type { LivePageInset, PageInset } from "./page-inset.ts";
import { fittedHeight, viewportRows } from "./sticky-height.ts";
import { SLACK_LINES, stickyLine } from "./sticky-line.ts";

/** How long the editor has to rest before a sticky inset moves or resizes. */
export const SETTLE_MILLISECONDS = 150;

/** Where an inset is wanted. */
export interface Wanted {
  /** The line the inset is below when nothing holds it. */
  natural: number;
  /** The most lines the inset takes. */
  height: number;
  /** How many lines the code it is about takes; that code gets the room first. */
  codeLines: number;
}

/** The line an inset is below, and its height in lines. */
export interface Place {
  line: number;
  height: number;
}

/** What a live inset is made of. */
interface LiveInset<Change> {
  editor: TextEditor;
  isSticky: boolean;
  wanted: Wanted;
  /** What an `update` makes of where the inset is wanted. */
  apply(change: Change): Wanted;
  /** Opens an inset with its page, which starts with what `handover` holds; undefined when VS Code refuses. */
  open(opening: Place & { handover?: Handover }): PageInset | undefined;
}

/** Opens an inset that can move; undefined when VS Code refuses the first one. */
export function openLiveInset<Change>({ editor, isSticky, wanted: initial, apply, open }: LiveInset<Change>) {
  let wanted = initial;
  let rows: number | undefined;

  function target(shown?: Place) {
    if (!isSticky) {
      return {
        line: wanted.natural,
        height: wanted.height
      };
    }

    const view = {
      visible: editor.visibleRanges,
      lineCount: editor.document.lineCount
    };
    rows = viewportRows({
      ...view,
      ...(shown && {
        shown
      }),
      ...(rows !== undefined && {
        previous: rows
      })
    });
    const fitted = fittedHeight({
      height: wanted.height,
      codeLines: wanted.codeLines,
      ...(rows !== undefined && {
        rows
      })
    });
    const height = shown && Math.abs(fitted - shown.height) <= SLACK_LINES ? shown.height : fitted;
    const line = stickyLine({
      ...view,
      natural: wanted.natural,
      height,
      ...(shown && {
        current: shown.line,
        currentHeight: shown.height
      })
    });
    return {
      line,
      height
    };
  }

  let place = target();
  const first = open(place);
  if (!first) {
    return undefined;
  }

  let current = first;
  /** The last of what a page left behind: one that has not drawn yet leaves nothing, and its predecessor's stands. */
  let kept: Handover = {};
  /** The inset a move replaces, on screen until the new page runs. */
  let retiring: PageInset | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isMoving = false;
  let isMoveOwed = false;
  let isDisposed = false;
  const disposal = new EventEmitter<void>();
  const scrolling = isSticky
    ? window.onDidChangeTextEditorVisibleRanges(({ textEditor }) => {
        if (textEditor === editor) {
          moveSoon();
        }
      })
    : undefined;

  function stop() {
    isDisposed = true;
    clearTimeout(timer);
    scrolling?.dispose();
    retiring?.dispose();
  }

  /** Ends the whole thing when the inset in use goes; one that a move replaced goes unnoticed. */
  function watch(inset: PageInset) {
    inset.onDidDispose(() => {
      if (inset !== current) {
        return;
      }

      stop();
      disposal.fire();
      disposal.dispose();
    });
  }

  /**
   * Disposes an inset a move replaced. Removing rows above what is on screen pulls the code up, so the editor scrolls
   * back by as many; VS Code scrolls only the active editor for an extension.
   */
  async function remove({ inset, line, height }: Place & { inset: PageInset }) {
    const top = editor.visibleRanges[0]?.start.line;
    const isAbove = top !== undefined && line < top - 1;
    inset.dispose();

    const canHoldCode = isAbove && window.activeTextEditor === editor;
    if (!canHoldCode) {
      return;
    }

    await commands.executeCommand("editorScroll", {
      to: "up",
      by: "wrappedLine",
      value: height
    });
  }

  /** Moves once the editor rests: what it shows is only then what it will keep showing. */
  function moveSoon() {
    clearTimeout(timer);
    timer = setTimeout(move, SETTLE_MILLISECONDS);
  }

  async function move() {
    if (isMoving) {
      isMoveOwed = true;
      return;
    }

    function isSamePlace(next: Place) {
      return next.line === place.line && next.height === place.height;
    }

    const isNothingToDo = isDisposed || isSamePlace(target(place));
    if (isNothingToDo) {
      return;
    }

    isMoving = true;
    kept = {
      ...kept,
      ...(await askHandover(current.webview))
    };
    // The editor may have scrolled on while the page answered
    const next = target(place);
    const isCalledOff = isDisposed || isSamePlace(next);
    const opened = isCalledOff
      ? undefined
      : open({
          ...next,
          handover: kept
        });
    if (opened) {
      const previous = current;
      const left = place;
      retiring = previous;
      current = opened;
      place = next;
      watch(opened);
      await whenShown({
        webview: opened.webview,
        hasSnapshot: kept.snapshot !== undefined
      });
      retiring = undefined;
      await remove({
        inset: previous,
        ...left
      });
    }

    isMoving = false;

    const shouldMoveAgain = isMoveOwed && !isDisposed;
    if (shouldMoveAgain) {
      isMoveOwed = false;
      moveSoon();
    }
  }

  watch(first);
  const live: LivePageInset<Change> = {
    editor,
    get height() {
      return place.height;
    },
    get line() {
      return place.line;
    },
    get webview() {
      return current.webview;
    },
    onDidDispose: disposal.event,
    async update(change) {
      wanted = apply(change);
      await move();
    },
    dispose() {
      stop();
      current.dispose();
    }
  };
  return live;
}
