// VS Code loads a new document for any new HTML or webview options, so a swap writes neither into a webview that shows
// a page: the page client takes the open document to what the new version asks for, which VS Code is given once the page
// is hidden and not retained

import type { Webview, WebviewOptions } from "vscode";

import { createStore } from "#runtime/swap/kernel.ts";
import type { Store } from "#runtime/swap/kernel.ts";

import { documentOptions, needsNewDocument } from "./document-options.ts";
import type { PageClients } from "./page-client/clients.ts";
import { pinOrigin } from "./pin-origin.ts";

declare module "#runtime/swap/kept-states.ts" {
  interface KeptStates {
    shownPages: {
      /** The page each webview was first shown by its code, without nonces. */
      first: WeakMap<Webview, string>;
      /** The webviews a new version has not written its page to yet, by what to call them. */
      held: WeakMap<Webview, string>;
      /** The options the code last set. */
      wanted: WeakMap<Webview, Options>;
      /** The options, page and policy the new version asks for and the open document lacks. */
      options: WeakMap<Webview, Options>;
      pages: WeakMap<Webview, string>;
      policies: WeakMap<Webview, string>;
      /** The page each webview shows, as written before the client was put in it. */
      shown: WeakMap<Webview, string>;
      discards: { count: number };
    };
  }
}

/** A page's script nonces, new at each rendering of the same page. */
export const NONCES = /nonce(?:="|-)[^"' ]*/gu;
/** The policy a page declares. */
const POLICY = /<meta http-equiv="Content-Security-Policy" [^>]*>/gu;
/** What is added to a page's HTML so that VS Code loads it anew, as it does for a page it did not retain. */
const DISCARDED = /<!--vscode-svelte discarded \d+-->/gu;

type Options = WebviewOptions;

function policyOf(html: string) {
  return (html.match(POLICY) ?? []).join("").replace(NONCES, "");
}

/**
 * The `meta` of a development page shell that lists its declared sources, which differs without the page differing.
 */
function declaredSources(name: string | undefined) {
  const meta = name === undefined ? undefined : new RegExp(`<meta name="${name}" content="([^"]*)">`, "u");
  return {
    of: (html: string) => meta?.exec(html)?.[1],
    /** The page without what may differ in the same document. */
    strip: (html: string) => (meta ? html.replace(meta, "") : html).replace(DISCARDED, "")
  };
}

/** Keeps the page each webview shows while its code is swapped. */
export function createShownPages(
  parts: {
    /** Says what is pending */
    note?: ((line: string) => void) | undefined;
    store?: Store;
    /** The page as the webview is to be given it */
    links?: (webview: Webview, html: string) => string;
    /** The options as the webview is to be given them */
    widen?: (options: Options) => Options;
    /** The name of the declared sources' `meta` and message */
    sources?: string;
    /** Without one, what is new waits */
    client?: PageClients;
  } = {}
) {
  const { note = () => {}, store = createStore(), links = (_, html) => html, sources, client } = parts;
  const { widen = (options: Options) => options } = parts;
  const declared = declaredSources(sources);
  const state = store.state({
    name: "shownPages",
    create: () => ({
      /** The page each webview was first shown by its code, without nonces. */
      first: new WeakMap<Webview, string>(),
      /** The webviews a new version has not written its page to yet, by what to call them. */
      held: new WeakMap<Webview, string>(),
      /** The options the code last set. */
      wanted: new WeakMap<Webview, Options>(),
      /** The options, page and policy the new version asks for and the open document lacks. */
      options: new WeakMap<Webview, Options>(),
      pages: new WeakMap<Webview, string>(),
      policies: new WeakMap<Webview, string>(),
      /** The page each webview shows, as written before the client was put in it. */
      shown: new WeakMap<Webview, string>(),
      discards: {
        count: 0
      }
    })
  });
  const { first, held, wanted, options: asked, pages: next, policies, shown, discards } = state;

  function pageOf(html: string) {
    return declared.strip(html).replace(NONCES, "");
  }
  /** Only a development page shell routes its command links through the host. */
  function isShell(webview: Webview) {
    return declared.of(webview.html) !== undefined;
  }

  function realOf(options: Options) {
    return client ? client.real(options) : options;
  }
  /** The page a webview is to be given. */
  function pageFor({ webview, written, options }: { webview: Webview; written: string; options: Options }) {
    return client
      ? client.inject({
          webview,
          html: written,
          options
        })
      : written;
  }
  /** The options the code last set. */
  function codeOptions(webview: Webview) {
    return wanted.get(webview) ?? webview.options;
  }

  /** Takes the open document to what the new version asks for. */
  function morph({ webview, html, clients }: { webview: Webview; html: string; clients: PageClients }) {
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

  /** Tells the open page the sources its new version declares. */
  function sendSources({ webview, html }: { webview: Webview; html: string }) {
    const list = declared.of(html);
    const shown = declared.of(webview.html);
    const isNew = list !== undefined && shown !== undefined && list !== shown;
    if (isNew) {
      webview.postMessage({ [String(sources)]: list });
    }
  }

  /** Notes what a new version's first page asks that the open document lacks, and says so. */
  function compare({ webview, html, name }: { webview: Webview; html: string; name: string }) {
    if (client?.holds(webview)) {
      morph({
        webview,
        html,
        clients: client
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
       * @param name - What to call it
       */
      hold(webview: Webview, name: string) {
        held.set(webview, name);
        asked.delete(webview);
        next.delete(webview);
      },
      readOptions: (webview: Webview) => codeOptions(webview),
      readHtml: (webview: Webview) => shown.get(webview) ?? webview.html,
      /** Whether the code asks for the find widget, which VS Code is always given. */
      setFind(webview: Webview, isFind: boolean) {
        const isNews = client?.setFind(webview, isFind) && client.holds(webview);
        if (isNews) {
          client?.update({
            webview,
            options: codeOptions(webview)
          });
        }
      },
      writeOptions(webview: Webview, options: Options) {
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
      writeHtml(webview: Webview, html: string) {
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
      /** Gives a hidden page that is not to be retained a new document, with what was pending for it. */
      discard(webview: Webview) {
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

/** What `createShownPages` makes. */
export type ShownPages = ReturnType<typeof createShownPages>;

/** The setters of a facade over a webview, which write its page through what keeps the shown one. */
export function pageSetters(pages: ShownPages) {
  return {
    html: (webview: Webview, html: string) => pages.writeHtml(webview, html),
    options: (webview: Webview, options: WebviewOptions) => pages.writeOptions(webview, options)
  };
}
