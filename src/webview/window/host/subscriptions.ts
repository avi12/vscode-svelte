// The events one page listens to; each is a VS Code listener that ends with the page or its bridge
import * as vscode from "vscode";
import type { Disposable } from "vscode";

import { WINDOW_EVENT } from "#webview/window/schema/names.ts";
import type { WindowSubscription } from "#webview/window/schema/workspace.ts";

import { editorSnapshot } from "./editor.ts";
import { watchFiles } from "./watching/watch.ts";

/** What to listen to, and where each event's value goes. */
interface Listening {
  subscription: WindowSubscription;
  emit(value: unknown): void;
}

function listen({ subscription, emit }: Listening) {
  switch (subscription.event) {
    case WINDOW_EVENT.CHANGE_CONFIGURATION: {
      const { settings } = subscription;
      return vscode.workspace.onDidChangeConfiguration(change => {
        const affected = settings.filter(setting => change.affectsConfiguration(setting));
        if (affected.length > 0) {
          emit({ affected });
        }
      });
    }

    case WINDOW_EVENT.CHANGE_ACTIVE_TEXT_EDITOR:
      return vscode.window.onDidChangeActiveTextEditor(editor => emit(editorSnapshot(editor)));
    case WINDOW_EVENT.CHANGE_ACTIVE_COLOR_THEME:
      return vscode.window.onDidChangeActiveColorTheme(({ kind }) => emit({ kind }));
    case WINDOW_EVENT.WATCH_FILES:
      return watchFiles({
        target: subscription,
        emit
      });
  }
}

/** Keeps a page's listeners by the id the page gave each. */
export function createSubscriptions() {
  const listeners = new Map<number, Disposable>();

  function stop(id: number) {
    listeners.get(id)?.dispose();
    listeners.delete(id);
  }

  return {
    /**
     * Listens for `id`, once: a page asks again after a host swap, and may have asked this bridge already. Answers
     * whether it started now.
     */
    start({ id, ...listening }: Listening & { id: number }) {
      if (listeners.has(id)) {
        return false;
      }

      listeners.set(id, listen(listening));
      return true;
    },
    stop,
    clear() {
      for (const id of listeners.keys()) {
        stop(id);
      }
    }
  };
}
