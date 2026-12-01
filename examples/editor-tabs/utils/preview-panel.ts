import { Disposable, ViewColumn, window } from "vscode";
import type { Memento, Uri, WebviewPanel } from "vscode";
import { createGuard } from "vscode-svelte/guard";
import { showPage } from "vscode-svelte/webview";
import * as zod from "zod/mini";

import { isPageMessage } from "@/utils/protocol.ts";

import type { ActivePalette } from "./active-palette.ts";
import { PAGE, PREVIEW_PANEL } from "./ids.ts";
import { paletteState } from "./palette-document.ts";

/** Where the open preview's column is kept; unset while the preview is closed. */
const COLUMN_KEY = "previewColumn";

/** Guards the kept column: an earlier run stored it, so it is untyped data. */
const isViewColumn = createGuard(zod.enum(ViewColumn));

/** The open preview, and what listens on its behalf. */
interface Shown {
  panel: WebviewPanel;
  subscriptions: Disposable;
}

interface PreviewParts {
  extensionUri: Uri;
  state: Memento;
  active: ActivePalette;
}

/**
 * The preview, a webview panel (an editor tab). A host swap closes the panels the extension opened, so it remembers
 * that it was open, and the new code opens it again as soon as it is created.
 */
export function createPreviewPanel({ extensionUri, state, active }: PreviewParts) {
  let shown: Shown | undefined;

  function open(column: ViewColumn) {
    if (shown !== undefined) {
      shown.panel.reveal();
      return;
    }

    const panel = window.createWebviewPanel(PREVIEW_PANEL, "Palette Preview", {
      viewColumn: column,
      preserveFocus: true
    });
    const { webview } = panel;

    function send() {
      void webview.postMessage(paletteState(active.document));
    }

    function remember() {
      void state.update(COLUMN_KEY, panel.viewColumn);
    }

    const subscriptions = Disposable.from(
      showPage({
        webview,
        extensionUri,
        page: PAGE.PREVIEW,
        isMessage: isPageMessage,
        // The preview only reads: a request for the state is all it answers
        onMessage: send
      }),
      active.onDidChange(send),
      panel.onDidChangeViewState(remember),
      // Only the user's closing reaches this: `dispose` below stops listening before it closes the panel
      panel.onDidDispose(() => {
        void state.update(COLUMN_KEY, undefined);
        subscriptions.dispose();
        shown = undefined;
      })
    );
    shown = {
      panel,
      subscriptions
    };
    remember();
  }

  const column: unknown = state.get(COLUMN_KEY);
  if (isViewColumn(column)) {
    open(column);
  }

  return {
    open: () => open(ViewColumn.Beside),
    dispose() {
      shown?.subscriptions.dispose();
      shown?.panel.dispose();
      shown = undefined;
    }
  };
}
