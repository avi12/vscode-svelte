// @ts-check
// VS Code loads a new document for any new HTML or webview options, so a swap writes neither into a webview that shows
// a page: what the new version asks for waits until the page is hidden and not retained, or closed
"use strict";
const { createStore } = require("../../swap/kernel.cjs");
const { documentOptions, needsNewDocument } = require("./document-options.cjs");

/** A page's script nonces, new at each rendering of the same page. */
const NONCES = /nonce(?:="|-)[^"' ]*/gu;
/** The policy a page declares. */
const POLICY = /<meta http-equiv="Content-Security-Policy" [^>]*>/gu;
/** What is added to a page's HTML so that VS Code loads it anew, as it does for a page it did not retain. */
const DISCARDED = /<!--vscode-svelte discarded \d+-->/gu;

/** @typedef {import("vscode").Webview} Webview */
/** @typedef {import("vscode").WebviewOptions} Options */

/** @param {string} html */
function policyOf(html) {
  return (html.match(POLICY) ?? []).join("").replace(NONCES, "");
}

/**
 * The `meta` of a development page shell that lists its declared sources, which differs without the page differing.
 * @param {string | undefined} name
 */
function declaredSources(name) {
  const meta = name === undefined ? undefined : new RegExp(`<meta name="${name}" content="([^"]*)">`, "u");
  return {
    /** @param {string} html */
    of: (/** @type {string} */ html) => meta?.exec(html)?.[1],
    /** The page without what may differ in the same document. @param {string} html */
    strip: (/** @type {string} */ html) => (meta ? html.replace(meta, "") : html).replace(DISCARDED, "")
  };
}

/**
 * @param {object} [parts]
 * @param {(line: string) => void} [parts.note]  Says what is pending
 * @param {import("../../swap/kernel.cjs").Store} [parts.store]
 * @param {(webview: Webview, html: string) => string} [parts.links]  The page as the webview is to be given it
 * @param {(options: Options) => Options} [parts.widen]  The options as the webview is to be given them
 * @param {string} [parts.sources]  The name of the declared sources' `meta` and message
 */
function createShownPages(parts = {}) {
  const { note = () => {}, store = createStore(), links = (_, html) => html, sources } = parts;
  const { widen = (/** @type {Options} */ options) => options } = parts;
  const declared = declaredSources(sources);
  const state = store.state({
    name: "shownPages",
    create: () => ({
      /** The page each webview was first shown by its code, without nonces. */
      first: /** @type {WeakMap<Webview, string>} */ (new WeakMap()),
      /** The webviews a new version has not written its page to yet, by what to call them. */
      held: /** @type {WeakMap<Webview, string>} */ (new WeakMap()),
      /** The options the code last set. */
      wanted: /** @type {WeakMap<Webview, Options>} */ (new WeakMap()),
      /** The options, page and policy the new version asks for and the open document lacks. */
      options: /** @type {WeakMap<Webview, Options>} */ (new WeakMap()),
      pages: /** @type {WeakMap<Webview, string>} */ (new WeakMap()),
      policies: /** @type {WeakMap<Webview, string>} */ (new WeakMap()),
      discards: {
        count: 0
      }
    })
  });
  const { first, held, wanted, options: asked, pages: next, policies, discards } = state;

  /** @param {string} html */
  function pageOf(/** @type {string} */ html) {
    return declared.strip(html).replace(NONCES, "");
  }
  /** Only a development page shell routes its command links through the host. @param {Webview} webview */
  function isShell(webview) {
    return declared.of(webview.html) !== undefined;
  }

  /** Tells the open page the sources its new version declares. @param {{ webview: Webview, html: string }} parts */
  function sendSources({ webview, html }) {
    const list = declared.of(html);
    const shown = declared.of(webview.html);
    const isNew = list !== undefined && shown !== undefined && list !== shown;
    if (isNew) {
      webview.postMessage({ [String(sources)]: list });
    }
  }

  /**
   * Notes what a new version's first page asks that the open document lacks, and says so.
   * @param {{ webview: Webview, html: string, name: string }} parts
   */
  function compare({ webview, html, name }) {
    const isNewPolicy = policyOf(html) !== policyOf(webview.html);
    if (isNewPolicy) {
      policies.set(webview, policyOf(html));
    } else {
      policies.delete(webview);
    }

    const options = asked.get(webview);
    const isNewOptions =
      options !== undefined &&
      (isShell(webview)
        ? needsNewDocument({
            next: options,
            current: webview.options
          })
        : documentOptions(options) !== documentOptions(webview.options));
    const isNewPage = pageOf(html) !== (first.get(webview) ?? pageOf(webview.html));
    sendSources({
      webview,
      html
    });

    if (isNewPage || isNewOptions) {
      next.set(webview, links(webview, html));
      note(`Pending: ${name} keeps the page it shows; its new one applies once you hide or close it`);
    }
  }

  const { hold, readOptions, writeOptions, writeHtml, discard } = store.escape({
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
        next.delete(webview);
      },
      /** @param {Webview} webview */
      readOptions: (/** @type {Webview} */ webview) => wanted.get(webview) ?? webview.options,
      /**
       * @param {Webview} webview
       * @param {Options} options
       */
      writeOptions(/** @type {Webview} */ webview, /** @type {Options} */ options) {
        wanted.set(webview, options);
        const widened = widen(options);
        const isShowing = Boolean(webview.html);
        const isTakenOver = isShowing && held.has(webview);
        if (isTakenOver) {
          asked.set(webview, widened);
          return;
        }

        const pending = asked.get(webview);
        const isPending = pending !== undefined && documentOptions(pending) === documentOptions(widened);
        if (isShowing && isPending) {
          return;
        }

        asked.delete(webview);
        const isServed =
          isShowing &&
          isShell(webview) &&
          !needsNewDocument({
            next: widened,
            current: webview.options
          });
        if (!isServed) {
          webview.options = widened;
        }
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
          compare({
            webview,
            html,
            name
          });
          return;
        }

        if (!first.has(webview)) {
          first.set(webview, page);
        }

        const isPending = isShowing && policies.get(webview) === policyOf(html);
        if (isPending) {
          return;
        }

        const written = links(webview, html);
        sendSources({
          webview,
          html: written
        });

        if (declared.strip(webview.html) !== declared.strip(written)) {
          next.delete(webview);
          webview.html = written;
        }
      },
      /**
       * Gives a hidden page that is not to be retained a new document, with what was pending for it.
       * @param {Webview} webview
       */
      discard(/** @type {Webview} */ webview) {
        if (!webview.html) {
          return;
        }

        const options = asked.get(webview);
        if (options) {
          asked.delete(webview);
          webview.options = options;
        }

        const html = next.get(webview) ?? webview.html.replace(DISCARDED, "");
        next.delete(webview);
        policies.delete(webview);
        first.set(webview, pageOf(html));
        discards.count++;
        webview.html = `${html}<!--vscode-svelte discarded ${discards.count}-->`;
      }
    }
  });

  return {
    hold,
    readOptions,
    writeOptions,
    writeHtml,
    discard
  };
}

/** @typedef {ReturnType<typeof createShownPages>} ShownPages */

module.exports = {
  createShownPages,
  NONCES
};
