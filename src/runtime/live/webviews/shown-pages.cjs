// @ts-check
// VS Code loads a new document for any new HTML or webview options, so a swap writes neither into a webview that shows
// a page: the page client takes the open document to what the new version asks for, which VS Code is given once the page
// is hidden and not retained
"use strict";
const { createStore } = require("../../swap/kernel.cjs");
const { documentOptions, needsNewDocument } = require("./document-options.cjs");
const { pinOrigin } = require("./pin-origin.cjs");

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
 * @param {import("./page-client/clients.cjs").PageClients} [parts.client]  Without one, what is new waits
 */
function createShownPages(parts = {}) {
  const { note = () => {}, store = createStore(), links = (_, html) => html, sources, client } = parts;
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
      /** The page each webview shows, as written before the client was put in it. */
      shown: /** @type {WeakMap<Webview, string>} */ (new WeakMap()),
      discards: {
        count: 0
      }
    })
  });
  const { first, held, wanted, options: asked, pages: next, policies, shown, discards } = state;

  /** @param {string} html */
  function pageOf(/** @type {string} */ html) {
    return declared.strip(html).replace(NONCES, "");
  }
  /** Only a development page shell routes its command links through the host. @param {Webview} webview */
  function isShell(webview) {
    return declared.of(webview.html) !== undefined;
  }

  /** @param {Options} options */
  function realOf(/** @type {Options} */ options) {
    return client ? client.real(options) : options;
  }
  /** The page a webview is to be given. @param {{ webview: Webview, written: string, options: Options }} parts */
  function pageFor({ webview, written, options }) {
    return client
      ? client.inject({
          webview,
          html: written,
          options
        })
      : written;
  }
  /** The options the code last set. @param {Webview} webview */
  function codeOptions(/** @type {Webview} */ webview) {
    return wanted.get(webview) ?? webview.options;
  }

  /**
   * Takes the open document to what the new version asks for.
   * @param {{ webview: Webview, html: string }} parts
   */
  function morph({ webview, html }) {
    const clients = /** @type {import("./page-client/clients.cjs").PageClients} */ (client);
    const options = codeOptions(webview);
    const real = realOf(asked.get(webview) ?? webview.options);
    const isNewPage = pageOf(html) !== first.get(webview);
    const written = links(webview, html);
    const open = shown.get(webview) ?? webview.html;
    const from = shown.get(webview) ?? written;
    // The open document's policy stays, so what runs in it stays on the origin that policy names
    const pinned = pinOrigin({
      open,
      html: written
    });
    const to = isNewPage ? pinned : from;
    sendSources({
      webview,
      html: written
    });
    clients.route({
      webview,
      next: real,
      current: webview.options,
      policies: [policyOf(webview.html), policyOf(pinned)]
    });
    clients.update({
      webview,
      options,
      from,
      to
    });

    const isNewDocument = isNewPage || asked.has(webview);
    if (isNewDocument) {
      shown.set(webview, to);
      first.set(webview, pageOf(html));
      // A document made anew is not held to the open one's origin
      next.set(
        webview,
        pageFor({
          webview,
          written: isNewPage ? written : to,
          options
        })
      );
    }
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
    if (client?.holds(webview)) {
      morph({
        webview,
        html
      });
      return;
    }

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

  const { hold, readOptions, readHtml, writeOptions, writeHtml, setFind, discard } = store.escape({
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
      readOptions: (/** @type {Webview} */ webview) => codeOptions(webview),
      /** @param {Webview} webview */
      readHtml: (/** @type {Webview} */ webview) => shown.get(webview) ?? webview.html,
      /**
       * Whether the code asks for the find widget, which VS Code is always given.
       * @param {Webview} webview
       * @param {boolean} isFind
       */
      setFind(/** @type {Webview} */ webview, /** @type {boolean} */ isFind) {
        const isNews = client?.setFind(webview, isFind) && client.holds(webview);
        if (isNews) {
          client?.update({
            webview,
            options: codeOptions(webview)
          });
        }
      },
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
        const real = realOf(widened);
        const isServed =
          isShowing &&
          isShell(webview) &&
          !needsNewDocument({
            next: real,
            current: webview.options
          });
        if (!isServed) {
          webview.options = real;
        }

        const isTold = isShowing && client?.holds(webview);
        if (isTold) {
          client?.update({
            webview,
            options
          });
        }
      },
      /**
       * @param {Webview} webview
       * @param {string} html
       */
      writeHtml(/** @type {Webview} */ webview, /** @type {string} */ html) {
        const isUnset = client !== undefined && !webview.html && !wanted.has(webview);
        if (isUnset) {
          writeOptions(webview, webview.options);
        }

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

        if (declared.strip(shown.get(webview) ?? webview.html) !== declared.strip(written)) {
          const options = asked.get(webview);
          if (options) {
            asked.delete(webview);
            webview.options = realOf(options);
          }

          next.delete(webview);

          if (client) {
            shown.set(webview, written);
          }

          webview.html = pageFor({
            webview,
            written,
            options: codeOptions(webview)
          });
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
          webview.options = realOf(options);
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
    readHtml,
    writeOptions,
    writeHtml,
    setFind,
    discard
  };
}

/** @typedef {ReturnType<typeof createShownPages>} ShownPages */

module.exports = {
  createShownPages,
  NONCES
};
