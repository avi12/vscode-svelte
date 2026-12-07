// @ts-check
// The pages shown between editor lines outlive a swap: one the stopping generation disposes is held for a while, and the
// next generation asking for the same place gets it back, with its page as it was
"use strict";
const { createStore } = require("../swap/kernel.cjs");
const { NONCES } = require("./surfaces.cjs");

/** How long the next generation has to ask for an inset again; it may open its editor first. */
const HELD_MILLISECONDS = 3000;

/** What a shell allows and which options it was made for; only a new document applies a change of either. */
const SHELL_RULES = /<meta (?:http-equiv="Content-Security-Policy"|name="vscode-svelte-options") [^>]*>/gu;

/** @param {string} html */
function rulesOf(html) {
  return (html.match(SHELL_RULES) ?? []).join("").replace(NONCES, "");
}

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
 */
function createInsetKeeper({ window, store = createStore() }) {
  const state = store.state({
    name: "insets",
    create: () => ({
      insets: /** @type {Map<string, Held>} */ (new Map()),
      isSwapping: false,
      timer: /** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined)
    })
  });
  const { insets } = state;

  /** The inset's webview, whose shown page stays unless its rules changed: new HTML would load it again. */
  const keepingShownPage = store.facading({
    name: "insets.page",
    get: {
      html: (/** @type {any} */ webview) => webview.html,
      options: (/** @type {any} */ webview) => webview.options,
      cspSource: (/** @type {any} */ webview) => webview.cspSource,
      onDidReceiveMessage: (/** @type {any} */ webview) => webview.onDidReceiveMessage
    },
    set: {
      html(/** @type {any} */ webview, html) {
        const isNewShell = webview.html === "" || rulesOf(webview.html) !== rulesOf(html);
        if (isNewShell) {
          webview.html = html;
        }
      },
      options(/** @type {any} */ webview, options) {
        webview.options = options;
      }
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
