// @ts-check
// The pages shown between editor lines outlive a swap: one the stopping generation disposes is held for a while, and the
// next generation asking for the same place gets it back, with its page as it was
"use strict";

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
 */
function createInsetKeeper({ window }) {
  /** @type {Map<string, Held>} */
  const insets = new Map();
  let isSwapping = false;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;

  /**
   * The inset's webview, whose shown page stays: new HTML would load it again.
   * @param {any} webview
   */
  function keepingShownPage(webview) {
    return {
      get html() {
        return webview.html;
      },
      set html(html) {
        if (webview.html === "") {
          webview.html = html;
        }
      },
      get options() {
        return webview.options;
      },
      set options(options) {
        webview.options = options;
      },
      get cspSource() {
        return webview.cspSource;
      },
      get onDidReceiveMessage() {
        return webview.onDidReceiveMessage;
      },
      /** @param {unknown} message */
      postMessage: message => webview.postMessage(message),
      /** @param {unknown} uri */
      asWebviewUri: uri => webview.asWebviewUri(uri)
    };
  }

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
      dispose() {
        if (isSwapping) {
          held.isReleased = true;
          return;
        }

        insets.delete(key);
        inset.dispose();
      }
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
    inset.onDidDispose(() => {
      if (insets.get(key) === held) {
        insets.delete(key);
      }
    });
    return lend({
      key,
      held
    });
  }

  function disposeReleased() {
    for (const [key, held] of insets) {
      if (held.isReleased) {
        insets.delete(key);
        held.inset.dispose();
      }
    }
  }

  return {
    create,
    beginSwap() {
      isSwapping = true;
    },
    /** The next generation runs: what it does not ask for soon goes. */
    endSwap() {
      if (!isSwapping) {
        return;
      }

      isSwapping = false;
      clearTimeout(timer);
      timer = setTimeout(disposeReleased, HELD_MILLISECONDS);
    },
    /** Loader shutdown. */
    dispose() {
      clearTimeout(timer);
      isSwapping = false;
      disposeReleased();
    }
  };
}

module.exports = {
  createInsetKeeper,
  HELD_MILLISECONDS
};
