// @ts-check
// The development webviews whose pages hold the client, and what each is told. Every one is given scripts and forms,
// so that the code can switch them with the page open; what the code leaves off, the client and the policy hold back
"use strict";
const { createStore } = require("../../../swap/kernel.cjs");
const { answer, routesFor } = require("./bridge.cjs");
const { CLIENT_MARK, withClient } = require("./inject.cjs");

/** What the swap message's key takes for the client's messages. */
const PAGE_SUFFIX = "/page";

/** @typedef {import("vscode").Webview} Webview */
/** @typedef {import("vscode").WebviewOptions} Options */

/**
 * @param {object} parts
 * @param {any} parts.vscode
 * @param {string} parts.swapMessage
 * @param {(line: string) => void} [parts.note]
 * @param {import("../../../swap/kernel.cjs").Store} [parts.store]
 */
function createPageClients({ vscode, swapMessage, note = () => {}, store = createStore() }) {
  const key = `${swapMessage}${PAGE_SUFFIX}`;
  const records = store.state({
    name: "pageClients",
    create: () =>
      /** @type {WeakMap<Webview, { nonce: string, isFind: boolean, routes: import("./bridge.cjs").Route[], isHeard: boolean }>} */ (
        new WeakMap()
      )
  });

  /** @param {Webview} webview */
  function recordOf(webview) {
    let record = records.get(webview);
    if (!record) {
      record = {
        nonce: globalThis.crypto.randomUUID().replaceAll("-", ""),
        isFind: true,
        routes: [],
        isHeard: false
      };
      records.set(webview, record);
    }

    return record;
  }

  /** What the code lets the page do. @param {{ webview: Webview, options: Options }} parts */
  function flags({ webview, options }) {
    const isScripted = options.enableScripts === true;
    return {
      scripts: isScripted,
      forms: options.enableForms ?? isScripted,
      find: recordOf(webview).isFind
    };
  }

  const heard = store.delegating({
    name: "pageClients.heard",
    implementation(/** @type {Webview} */ webview, /** @type {unknown} */ message) {
      answer({
        vscode,
        key,
        routesOf: shown => recordOf(shown).routes,
        webview,
        message
      }).catch(error => note(`Could not serve an open page: ${Object(error).message}`));
    }
  });

  return {
    flags,
    /** The options a webview is really given. @param {Options} options */
    real(options) {
      // The same object's own hidden marks stay: `mergedOptions` notes what the caller set on it
      const real = Object.defineProperties({}, Object.getOwnPropertyDescriptors(options));
      return Object.assign(real, {
        enableScripts: true,
        enableForms: true
      });
    },
    /** The page a webview is really given. @param {{ webview: Webview, html: string, options: Options }} parts */
    inject({ webview, html, options }) {
      return withClient({
        html,
        settings: {
          key,
          nonce: recordOf(webview).nonce,
          ...flags({
            webview,
            options
          })
        }
      });
    },
    /** @param {Webview} webview */
    holds: (/** @type {Webview} */ webview) => webview.html.includes(CLIENT_MARK),
    /** @param {Webview} webview @param {boolean} isFind */
    setFind(/** @type {Webview} */ webview, /** @type {boolean} */ isFind) {
      const record = recordOf(webview);
      const isChanged = record.isFind !== isFind;
      record.isFind = isFind;
      return isChanged;
    },
    /** Routes for what an open page's document does not give it. */
    route(/** @type {Parameters<typeof routesFor>[0]} */ parts) {
      const record = recordOf(parts.webview);
      record.routes = routesFor(parts);

      if (!record.isHeard) {
        record.isHeard = true;
        // Not a generation's: the webview and its page outlive them
        parts.webview.onDidReceiveMessage?.(heard(parts.webview));
      }
    },
    /**
     * Tells the open page its new options, with its new source if that is what changed.
     * @param {{ webview: Webview, options: Options, from?: string, to?: string }} parts
     */
    update({ webview, options, from, to }) {
      webview.postMessage({
        [key]: {
          options: flags({
            webview,
            options
          }),
          proxied: recordOf(webview).routes.map(({ prefix }) => prefix),
          from,
          to
        }
      });
    }
  };
}

/** @typedef {ReturnType<typeof createPageClients>} PageClients */

module.exports = { createPageClients };
