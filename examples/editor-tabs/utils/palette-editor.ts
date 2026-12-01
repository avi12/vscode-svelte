import { Disposable, workspace } from "vscode";
import type { CustomTextEditorProvider, TextDocument, Uri, WebviewPanel } from "vscode";
import { showPage } from "vscode-svelte/webview";

import { MESSAGE } from "@/utils/messages.ts";
import { isPageMessage } from "@/utils/protocol.ts";

import type { ActivePalette } from "./active-palette.ts";
import { PAGE } from "./ids.ts";
import { paletteState, writeColors } from "./palette-document.ts";

/** Edits a `*.palette.json` document in a Svelte page; the text document stays the one source of truth. */
export function createPaletteEditor({ extensionUri, active }: { extensionUri: Uri; active: ActivePalette }) {
  return {
    resolveCustomTextEditor(document: TextDocument, panel: WebviewPanel) {
      const { webview } = panel;

      function send() {
        void webview.postMessage(paletteState(document));
      }

      if (panel.active) {
        active.select(document);
      }

      const subscriptions = Disposable.from(
        showPage({
          webview,
          extensionUri,
          page: PAGE.PALETTE_EDITOR,
          isMessage: isPageMessage,
          onMessage(message) {
            switch (message.type) {
              case MESSAGE.REQUEST_STATE:
                send();
                return;
              case MESSAGE.SET_COLORS:
                void writeColors({
                  document,
                  colors: message.colors
                });
                return;
            }
          }
        }),
        // Typing, undo, redo, revert and changes on disk all arrive here
        workspace.onDidChangeTextDocument(change => {
          if (change.document !== document) {
            return;
          }

          send();
        }),
        panel.onDidChangeViewState(() => {
          if (!panel.active) {
            return;
          }

          active.select(document);
        })
      );
      panel.onDidDispose(() => {
        subscriptions.dispose();
        active.release(document);
      });
    }
  } satisfies CustomTextEditorProvider;
}
