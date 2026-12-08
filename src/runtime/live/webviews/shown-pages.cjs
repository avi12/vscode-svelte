// @ts-check
// VS Code loads a new document for any new HTML or webview options, so a swap writes neither into a webview that shows
// a page: what the new version asks for waits until the user closes it
"use strict";
const { createStore } = require("../../swap/kernel.cjs");

/** A page's script nonces, new at each rendering of the same page. */
const NONCES = /nonce(?:="|-)[^"' ]*/gu;
/** The policy a page declares. */
const POLICY = /<meta http-equiv="Content-Security-Policy" [^>]*>/gu;

/** @typedef {import("vscode").Webview} Webview */
/** @typedef {import("vscode").WebviewOptions} Options */

/** @param {string} html */
function pageOf(html) {
  return html.replace(NONCES, "");
}

/** @param {string} html */
function policyOf(html) {
  return pageOf((html.match(POLICY) ?? []).join(""));
}

/**
 * What VS Code compares to tell whether options need a new document.
 * @param {Options | undefined} options
 */
function documentOptions(options) {
  const { enableScripts = false, enableForms, enableCommandUris, localResourceRoots, portMapping } = options ?? {};
  return JSON.stringify([
    enableScripts,
    enableForms ?? enableScripts,
    enableCommandUris ?? false,
    localResourceRoots?.map(String) ?? null,
    portMapping ?? []
  ]);
}

/**
 * @param {object} [parts]
 * @param {(line: string) => void} [parts.note]  Says what is pending
 * @param {import("../../swap/kernel.cjs").Store} [parts.store]
 * @param {(webview: Webview, html: string) => string} [parts.links]  The page as the webview is to be given it
 */
function createShownPages({ note = () => {}, store = createStore(), links = (_, html) => html } = {}) {
  const state = store.state({
    name: "shownPages",
    create: () => ({
      /** The page each webview was first shown by its code, without nonces. */
      first: /** @type {WeakMap<Webview, string>} */ (new WeakMap()),
      /** The webviews a new version has not written its page to yet, by what to call them. */
      held: /** @type {WeakMap<Webview, string>} */ (new WeakMap()),
      /** The options and policy the new version asks for and the open document lacks. */
      options: /** @type {WeakMap<Webview, Options>} */ (new WeakMap()),
      policies: /** @type {WeakMap<Webview, string>} */ (new WeakMap())
    })
  });
  const { first, held, options: asked, policies } = state;

  const { hold, readOptions, writeOptions, writeHtml } = store.escape({
    prefix: "shownPages",
    functions: {
      /**
       * A new version takes the webview over: its next page and options are compared, not written.
       * @param {Webview} webview
       * @param {string} name  What to call it
       */
      hold(/** @type {Webview} */ webview, /** @type {string} */ name) {
        held.set(webview, name);
        asked.delete(webview);
      },
      /** @param {Webview} webview */
      readOptions: (/** @type {Webview} */ webview) => asked.get(webview) ?? webview.options,
      /**
       * @param {Webview} webview
       * @param {Options} options
       */
      writeOptions(/** @type {Webview} */ webview, /** @type {Options} */ options) {
        const isShowing = Boolean(webview.html);
        const isTakenOver = isShowing && held.has(webview);
        if (isTakenOver) {
          asked.set(webview, options);
          return;
        }

        const pending = asked.get(webview);
        const isPending = pending !== undefined && documentOptions(pending) === documentOptions(options);
        if (isShowing && isPending) {
          return;
        }

        asked.delete(webview);
        webview.options = options;
      },
      /**
       * @param {Webview} webview
       * @param {string} html
       */
      writeHtml(/** @type {Webview} */ webview, /** @type {string} */ html) {
        const page = pageOf(html);
        const name = held.get(webview);
        held.delete(webview);
        const isShowing = Boolean(webview.html);
        const isFirstOfVersion = isShowing && name !== undefined;
        if (isFirstOfVersion) {
          const isNewPolicy = policyOf(html) !== policyOf(webview.html);
          if (isNewPolicy) {
            policies.set(webview, policyOf(html));
          } else {
            policies.delete(webview);
          }

          const options = asked.get(webview);
          const isNewOptions = options !== undefined && documentOptions(options) !== documentOptions(webview.options);
          const isNewPage = page !== (first.get(webview) ?? pageOf(webview.html));
          if (isNewPage || isNewOptions) {
            note(`Pending: ${name} keeps the page it shows; its new one applies once you close and open it`);
          }

          return;
        }

        if (!first.has(webview)) {
          first.set(webview, page);
        }

        const isPending = isShowing && policies.get(webview) === policyOf(html);
        const written = isPending ? html : links(webview, html);
        const isWritten = !isPending && webview.html !== written;
        if (isWritten) {
          webview.html = written;
        }
      }
    }
  });

  return {
    hold,
    readOptions,
    writeOptions,
    writeHtml
  };
}

/** @typedef {ReturnType<typeof createShownPages>} ShownPages */

module.exports = {
  createShownPages,
  NONCES
};
