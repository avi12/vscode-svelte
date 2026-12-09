// @ts-check
// What a development page runs before anything of its own, so that it can take a new version of itself and of its
// webview's options without a new document. It is sent into the page as text: it may use nothing outside itself
"use strict";

/**
 * @typedef {object} Settings
 * @property {string} key  Names this client's messages
 * @property {string} nonce  What the open document's policy lets a script it adds carry
 * @property {boolean} scripts  Whether the code lets the page run scripts
 * @property {boolean} forms  Whether the code lets the page submit forms
 * @property {boolean} find  Whether the code asks for the find widget
 */
/** @typedef {ReturnType<typeof import("./lifetime.cjs").trackLifetime>} Lifetime */

/**
 * @param {object} parts
 * @param {Settings} parts.settings
 * @param {typeof import("./lifetime.cjs").trackLifetime} parts.trackLifetime
 * @param {typeof import("./morph.cjs").createMorph} parts.createMorph
 * @param {typeof import("./proxy.cjs").createProxy} parts.createProxy
 */
function pageClient({ settings, trackLifetime, createMorph, createProxy }) {
  const { key, nonce } = settings;
  const state = {
    scripts: settings.scripts,
    forms: settings.forms,
    find: settings.find
  };
  const page = /** @type {any} */ (globalThis);
  const acquire = page.acquireVsCodeApi;
  /** @type {any} */
  let api;
  // One API for the page, so a script that runs again, and this client, are handed the one there is
  function host() {
    return (api ??= acquire?.());
  }

  if (acquire) {
    page.acquireVsCodeApi = host;
  }

  const listen = window.addEventListener.bind(window);
  const proxy = createProxy({
    key,
    post: (/** @type {unknown} */ message) => host()?.postMessage(message)
  });
  /** @type {MessageEvent[] | undefined} Held back while scripts run again, so none arrives before its listener */
  let held;

  listen(
    "message",
    event => {
      const data = event.data?.[key];
      if (data === undefined) {
        if (held) {
          event.stopImmediatePropagation();
          held.push(event);
        }

        return;
      }

      event.stopImmediatePropagation();

      if (data.response) {
        proxy.answer(data.response);
        return;
      }

      queue = queue.then(() => update(data)).catch(error => console.error(error));
    },
    true
  );

  const lifetime = trackLifetime();
  const morph = createMorph({
    nonce,
    lifetime
  });
  let queue = Promise.resolve();

  /** @param {any} data  A new version of the page, of its options, or of both */
  async function update(data) {
    const wereScripts = state.scripts;
    Object.assign(state, data.options);
    proxy.route(data.proxied ?? []);

    if (data.to === undefined) {
      return;
    }

    held = [];
    try {
      await morph.apply({
        from: data.from,
        to: data.to,
        scripts: state.scripts,
        isToggled: wereScripts !== state.scripts
      });
    } finally {
      const missed = held;
      held = undefined;
      for (const event of missed) {
        window.dispatchEvent(
          new MessageEvent("message", {
            data: event.data,
            origin: event.origin
          })
        );
      }
    }
  }

  document.addEventListener(
    "submit",
    event => {
      if (!state.forms) {
        event.preventDefault();
      }
    },
    true
  );
  const { submit } = HTMLFormElement.prototype;
  HTMLFormElement.prototype.submit = function () {
    if (state.forms) {
      submit.call(this);
    }
  };

  // Added after the page's own listeners and before VS Code's, which it adds as the page loads
  document.addEventListener("DOMContentLoaded", () =>
    listen("keydown", event => {
      const isFind = (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "f";
      if (isFind && !state.find) {
        event.stopImmediatePropagation();
      }
    })
  );
}

module.exports = { pageClient };
