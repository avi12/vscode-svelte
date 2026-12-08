// @ts-check
// The pages shown between editor lines outlive a swap: one the stopping generation disposes is held for a while, and the
// next generation asking for the same place gets it back, with its page as it was
"use strict";
const { createStore } = require("../swap/kernel.cjs");
const { createShownPages } = require("./webviews/shown-pages.cjs");

/** How long the next generation has to ask for an inset again; it may open its editor first. */
const HELD_MILLISECONDS = 3000;

/** @typedef {import("./disposables.cjs").Disposable} Disposable */
/**
 * An inset VS Code made, for as long as it lives.
 * @typedef {object} Held
 * @property {any} inset VS Code's.
 * @property {boolean} isReleased Whether its generation let go of it during a swap.
 */

/**
 * @param {object} parts
 * @param {any} parts.window VS Code's `window`.
 * @param {import("../swap/kernel.cjs").Store} [parts.store]
 * @param {import("./webviews/shown-pages.cjs").ShownPages} [parts.pages]
 */
function createInsetKeeper({ window, store = createStore(), pages = createShownPages({ store }) }) {
  const state = store.state({
    name: "insets",
    create: () => ({
      insets: /** @type {Map<string, Held>} */ (new Map()),
      isSwapping: false,
      timer: /** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined)
    })
  });
  const { insets } = state;

  /** The inset's webview, whose shown page a new version does not replace. */
  const keepingShownPage = store.facading({
    name: "insets.page",
    get: {
      html: (/** @type {any} */ webview) => webview.html,
      options: (/** @type {any} */ webview) => pages.readOptions(webview),
      cspSource: (/** @type {any} */ webview) => webview.cspSource,
      onDidReceiveMessage: (/** @type {any} */ webview) => webview.onDidReceiveMessage
    },
    set: {
      html: (/** @type {any} */ webview, /** @type {string} */ html) => pages.writeHtml(webview, html),
      options: (/** @type {any} */ webview, /** @type {import("vscode").WebviewOptions} */ options) =>
        pages.writeOptions(webview, options)
    },
    call: {
      postMessage: (/** @type {any} */ webview, /** @type {unknown} */ message) => webview.postMessage(message),
      asWebviewUri: (/** @type {any} */ webview, /** @type {unknown} */ uri) => webview.asWebviewUri(uri)
    }
  });

  const letGo = store.delegating({
    name: "insets.letGo",
    implementation(/** @type {{ key: string, held: Held }} */ { key, held }) {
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
    implementation(/** @type {{ key: string, held: Held }} */ { key, held }) {
      if (insets.get(key) === held) {
        insets.delete(key);
      }
    }
  });

  /**
   * What a generation gets: disposing it during a swap only lets go.
   * @param {{ key: string, held: Held }} parts
   */
  function lend({ key, held }) {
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
   * @param {...any} parts The editor, the line, the height and the webview options.
   */
  function create(...parts) {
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
    /** @type {Held} */
    const held = {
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

module.exports = {
  createInsetKeeper,
  HELD_MILLISECONDS
};
