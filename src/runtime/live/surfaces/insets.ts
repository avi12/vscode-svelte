// The pages shown between editor lines outlive a swap: one the stopping generation disposes is held for a while, and the
// next generation asking for the same place gets it back, with its page as it was

import type { WebviewOptions } from "vscode";

import { createStore } from "#runtime/swap/kernel.ts";
import type { Store } from "#runtime/swap/kernel.ts";

import { createShownPages } from "./webviews/shown-pages.ts";
import type { ShownPages } from "./webviews/shown-pages.ts";

/** How long the next generation has to ask for an inset again; it may open its editor first. */
export const HELD_MILLISECONDS = 3000;

/** An inset VS Code made, for as long as it lives. */
interface Held {
  /** VS Code's. */
  inset: any;
  /** Whether its generation let go of it during a swap. */
  isReleased: boolean;
}

/**
 *
 */
export function createInsetKeeper({
  window,
  store = createStore(),
  pages = createShownPages({ store })
}: {
  /** VS Code's `window`. */
  window: any;
  store?: Store;
  pages?: ShownPages;
}) {
  const state = store.state({
    name: "insets",
    create: () => ({
      insets: new Map() as Map<string, Held>,
      isSwapping: false,
      timer: undefined as ReturnType<typeof setTimeout> | undefined
    })
  });
  const { insets } = state;

  /** The inset's webview, whose shown page a new version does not replace. */
  const keepingShownPage = store.facading({
    name: "insets.page",
    get: {
      html: (webview: any) => webview.html,
      options: (webview: any) => pages.readOptions(webview),
      cspSource: (webview: any) => webview.cspSource,
      onDidReceiveMessage: (webview: any) => webview.onDidReceiveMessage
    },
    set: {
      html: (webview: any, html: string) => pages.writeHtml(webview, html),
      options: (webview: any, options: WebviewOptions) => pages.writeOptions(webview, options)
    },
    call: {
      postMessage: (webview: any, message: unknown) => webview.postMessage(message),
      asWebviewUri: (webview: any, uri: unknown) => webview.asWebviewUri(uri)
    }
  });

  const letGo = store.delegating({
    name: "insets.letGo",
    implementation({ key, held }: { key: string; held: Held }) {
      if (state.isSwapping) {
        held.isReleased = true;
        return;
      }

      insets.delete(key);
      held.inset.dispose();
    }
  });

  const forget = store.delegating({
    name: "insets.forget",
    implementation({ key, held }: { key: string; held: Held }) {
      if (insets.get(key) === held) {
        insets.delete(key);
      }
    }
  });

  /** What a generation gets: disposing it during a swap only lets go. */
  function lend({ key, held }: { key: string; held: Held }) {
    const { inset } = held;
    return {
      editor: inset.editor,
      line: inset.line,
      height: inset.height,
      webview: keepingShownPage(inset.webview),
      onDidDispose: inset.onDidDispose,
      dispose: letGo({
        key,
        held
      })
    };
  }

  /**
   * As `window.createWebviewTextEditorInset`, whose positional parameters it takes.
   * @param parts - The editor, the line, the height and the webview options.
   */
  function create(...parts: any[]) {
    const [editor, line, height] = parts;
    const key = [editor.document.uri.toString(), editor.viewColumn, line, height].join("|");
    const kept = insets.get(key);
    if (kept?.isReleased) {
      kept.isReleased = false;
      pages.hold(kept.inset.webview, `the inset at line ${line} of ${editor.document.uri}`);
      return lend({
        key,
        held: kept
      });
    }

    const inset = window.createWebviewTextEditorInset(...parts);

    const held: Held = {
      inset,
      isReleased: false
    };
    insets.set(key, held);
    inset.onDidDispose(
      forget({
        key,
        held
      })
    );
    return lend({
      key,
      held
    });
  }

  const { disposeReleased } = store.escape({
    prefix: "insets",
    functions: {
      disposeReleased() {
        for (const [key, held] of insets) {
          if (held.isReleased) {
            insets.delete(key);
            held.inset.dispose();
          }
        }
      }
    }
  });

  return {
    create,
    beginSwap() {
      state.isSwapping = true;
    },
    /** The next generation runs: what it does not ask for soon goes. */
    endSwap() {
      if (!state.isSwapping) {
        return;
      }

      state.isSwapping = false;
      clearTimeout(state.timer);
      state.timer = setTimeout(disposeReleased, HELD_MILLISECONDS);
    },
    /** Loader shutdown. */
    dispose() {
      clearTimeout(state.timer);
      state.isSwapping = false;
      disposeReleased();
    }
  };
}
