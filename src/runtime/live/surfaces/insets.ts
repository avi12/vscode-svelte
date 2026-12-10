// The pages shown between editor lines outlive a swap: one the stopping generation disposes is held for a while, and the
// next generation asking for the same place gets it back, with its page as it was

import type { Uri, Webview } from "vscode";

import { createShownPages } from "#runtime/live/webviews/shown-pages.ts";
import { pageSetters } from "#runtime/live/webviews/shown-pages.ts";
import type { ShownPages } from "#runtime/live/webviews/shown-pages.ts";
import { lazyShape } from "#runtime/shared/zod/guard.ts";
import { method } from "#runtime/shared/zod/shapes.ts";
import { createStore } from "#runtime/swap/kernel.ts";
import type { Store } from "#runtime/swap/kernel.ts";

declare module "#runtime/swap/kept-states.ts" {
  interface KeptStates {
    insets: {
      insets: Map<string, Held>;
      isSwapping: boolean;
      timer: ReturnType<typeof setTimeout> | undefined;
    };
  }
}

/** How long the next generation has to ask for an inset again; it may open its editor first. */
export const HELD_MILLISECONDS = 3000;

/** What this uses of VS Code's inset, which is a proposed API. */
interface Inset {
  editor: unknown;
  line: unknown;
  height: unknown;
  webview: Webview;
  onDidDispose(listener: () => unknown): unknown;
  dispose(): unknown;
}

const isInset = lazyShape<Inset>(z => ({
  editor: z.optional(z.unknown()),
  line: z.optional(z.unknown()),
  height: z.optional(z.unknown()),
  webview: z.looseObject({}),
  onDidDispose: method(z),
  dispose: method(z)
}));

/** The editor an inset is asked for in. */
interface InsetEditor {
  document: {
    uri: { toString(): string };
  };
  viewColumn?: unknown;
}

/** An inset VS Code made, for as long as it lives. */
interface Held {
  /** VS Code's. */
  inset: Inset;
  /** Whether its generation let go of it during a swap. */
  isReleased: boolean;
}

/** Keeps the insets over a swap. */
export function createInsetKeeper({
  window,
  store = createStore(),
  pages = createShownPages({ store })
}: {
  /** VS Code's `window`. */
  window: {
    createWebviewTextEditorInset?(...parts: unknown[]): unknown;
  };
  store?: Store;
  pages?: ShownPages;
}) {
  const state = store.state({
    name: "insets",
    create: () => ({
      insets: new Map<string, Held>(),
      isSwapping: false,
      timer: undefined
    })
  });
  const { insets } = state;

  /** The inset's webview, whose shown page a new version does not replace. */
  const keepingShownPage = store.facading({
    name: "insets.page",
    get: {
      html: (webview: Webview) => webview.html,
      options: (webview: Webview) => pages.readOptions(webview),
      cspSource: (webview: Webview) => webview.cspSource,
      onDidReceiveMessage: (webview: Webview) => webview.onDidReceiveMessage
    },
    set: pageSetters(pages),
    call: {
      postMessage: (webview: Webview, message: unknown) => webview.postMessage(message),
      asWebviewUri: (webview: Webview, uri: Uri) => webview.asWebviewUri(uri)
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
  function create(...parts: [editor: InsetEditor, line: number, height: number, ...rest: unknown[]]) {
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

    const inset = window.createWebviewTextEditorInset?.(...parts);
    if (!isInset(inset)) {
      throw new TypeError("VS Code made no inset");
    }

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
