// A page shown between the lines of an editor, through VS Code's proposed `editorInsets` API
// (https://github.com/microsoft/vscode/issues/85682)
import { window } from "vscode";
import type { TextEditor, Uri, WebviewOptions } from "vscode";

import { editorShell } from "./inset/editor-shell.ts";
import { insetLine, lineSpanLength } from "./inset/inset-placement.ts";
import type { InsetLines, InsetPlacement } from "./inset/inset-placement.ts";
import { openLiveInset } from "./inset/live-inset.ts";
import type { LivePageInset, PageInset } from "./inset/page-inset.ts";
import { pageOptions, showPage } from "./webview.ts";
import type { ShownPage } from "./webview.ts";

export { InsetPlacement } from "./inset/inset-placement.ts";
export type { InsetLines } from "./inset/inset-placement.ts";
export type { PageInset } from "./inset/page-inset.ts";

/** What `update` of a shown inset changes; what is left out stays. */
export interface InsetChange {
  lines?: InsetLines;
  placement?: InsetPlacement;
  height?: number;
}

/** An inset {@link showPageInset} made. */
export type ShownInset = LivePageInset<InsetChange>;

/** The part of `window` the proposal adds, which the published types lack. */
interface InsetWindow {
  createWebviewTextEditorInset(editor: TextEditor, line: number, height: number, options?: WebviewOptions): PageInset;
}

/** Where a page goes in an editor. */
export interface InsetPage<Message> extends Omit<ShownPage<Message>, "webview" | "onDidDispose" | "inset"> {
  editor: TextEditor;
  /** The zero-based line, or the span of lines, the page goes beside. */
  lines: InsetLines;
  /** Which side of {@link InsetPage.lines} the page goes on. */
  placement: InsetPlacement;
  /** How many editor lines tall the page is; with {@link InsetPage.isSticky}, how tall it is at most. */
  height: number;
  extensionUri: Uri;
  /**
   * Keeps the page on screen: while its place is scrolled out of view, it is held at the top or the bottom of the
   * editor, once scrolling rests. {@link InsetPage.lines} get the room first: in an editor too short for both, the
   * page is shorter than {@link InsetPage.height}.
   */
  isSticky?: boolean;
}

function hasInsets(value: object): value is InsetWindow {
  return "createWebviewTextEditorInset" in value && typeof value.createWebviewTextEditorInset === "function";
}

/**
 * Shows `page` between the lines of `editor`, as {@link showPage} does in a view. Undefined when VS Code does not let
 * this extension use the proposal: it takes `enabledApiProposals: ["editorInsets"]` in the manifest, and the
 * extension's id under `enable-proposed-api` in VS Code's `argv.json`, read when VS Code starts.
 *
 * VS Code can neither move nor resize an inset, so each move, by `update` or by the scrolling of a sticky one, loads
 * the page in a new webview: read `webview` anew each time, and keep what must survive with `setState`.
 */
export function showPageInset<Message>({
  editor,
  lines,
  placement,
  height,
  isSticky = false,
  ...page
}: InsetPage<Message>) {
  const api: object = window;
  if (!hasInsets(api)) {
    return undefined;
  }

  const insets: InsetWindow = api;
  let spot = {
    lines,
    placement,
    height
  };

  function wanted() {
    return {
      natural: insetLine(spot),
      height: spot.height,
      codeLines: lineSpanLength(spot.lines)
    };
  }

  return openLiveInset<InsetChange>({
    editor,
    isSticky,
    wanted: wanted(),
    apply(change) {
      spot = {
        ...spot,
        ...change
      };
      return wanted();
    },
    open({ line, height, handover: { state, snapshot } = {} }) {
      let inset: PageInset;
      try {
        inset = insets.createWebviewTextEditorInset(editor, line, height, pageOptions(page.extensionUri));
      } catch {
        // VS Code throws for an extension it has not enabled the proposal for
        return undefined;
      }

      const subscription = showPage({
        ...page,
        ...(snapshot !== undefined && {
          preview: snapshot
        }),
        webview: inset.webview,
        onDidDispose: inset.onDidDispose,
        inset: {
          ...editorShell(editor),
          ...(state !== undefined && {
            state
          }),
          ...(snapshot !== undefined && {
            isSnapshot: true
          })
        }
      });
      inset.onDidDispose(() => subscription.dispose());
      return inset;
    }
  });
}
