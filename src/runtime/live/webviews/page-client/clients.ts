// The development webviews whose pages hold the client, and what each is told. Every one is given scripts and forms,
// so that the code can switch them with the page open; what the code leaves off, the client and the policy hold back

import type { Webview, WebviewOptions } from "vscode";

import { createStore } from "#runtime/swap/kernel.ts";
import type { Store } from "#runtime/swap/kernel.ts";

import { answer, routesFor } from "./bridge.ts";
import type { Route } from "./bridge.ts";
import { CLIENT_MARK, withClient } from "./inject.ts";

declare module "#runtime/swap/kept-states.ts" {
  interface KeptStates {
    pageClients: WeakMap<
      Webview,
      {
        nonce: string;
        isFind: boolean;
        routes: Route[];
        isHeard: boolean;
      }
    >;
  }
}

/** What the swap message's key takes for the client's messages. */
const PAGE_SUFFIX = "/page";

type Options = WebviewOptions;

/** Talks to the pages that hold the client. */
export function createPageClients({
  vscode,
  swapMessage,
  note = () => {},
  store = createStore()
}: {
  vscode: Parameters<typeof answer>[0]["vscode"];
  swapMessage: string;
  note?: ((line: string) => void) | undefined;
  store?: Store;
}) {
  const key = `${swapMessage}${PAGE_SUFFIX}`;
  const records = store.state({
    name: "pageClients",
    create: () =>
      new WeakMap<
        Webview,
        {
          nonce: string;
          isFind: boolean;
          routes: Route[];
          isHeard: boolean;
        }
      >()
  });

  function recordOf(webview: Webview) {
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

  /** What the code lets the page do. */
  function flags({ webview, options }: { webview: Webview; options: Options }) {
    const isScripted = options.enableScripts === true;
    return {
      scripts: isScripted,
      forms: options.enableForms ?? isScripted,
      find: recordOf(webview).isFind
    };
  }

  const heard = store.delegating({
    name: "pageClients.heard",
    implementation(webview: Webview, message: unknown) {
      answer({
        vscode,
        key,
        routesOf: shown => recordOf(shown).routes,
        webview,
        message
      }).catch(error => note(`Could not serve an open page: ${error instanceof Error ? error.message : error}`));
    }
  });

  return {
    flags,
    /** The options a webview is really given. */
    real(options: Options) {
      // The same object's own hidden marks stay: `mergedOptions` notes what the caller set on it
      const real = Object.defineProperties({}, Object.getOwnPropertyDescriptors(options));
      return Object.assign(real, {
        enableScripts: true,
        enableForms: true
      });
    },
    /** The page a webview is really given. */
    inject({ webview, html, options }: { webview: Webview; html: string; options: Options }) {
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
    holds: (webview: Webview) => webview.html.includes(CLIENT_MARK),
    setFind(webview: Webview, isFind: boolean) {
      const record = recordOf(webview);
      const isChanged = record.isFind !== isFind;
      record.isFind = isFind;
      return isChanged;
    },
    /** Routes for what an open page's document does not give it. */
    route(parts: Parameters<typeof routesFor>[0]) {
      const record = recordOf(parts.webview);
      record.routes = routesFor(parts);

      if (!record.isHeard) {
        record.isHeard = true;
        // Not a generation's: the webview and its page outlive them
        parts.webview.onDidReceiveMessage?.(heard(parts.webview));
      }
    },
    /** Tells the open page its new options, with its new source if that is what changed. */
    update({ webview, options, from, to }: { webview: Webview; options: Options; from?: string; to?: string }) {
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

/** What `createPageClients` makes. */
export type PageClients = ReturnType<typeof createPageClients>;
