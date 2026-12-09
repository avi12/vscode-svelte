// `chrome.*` for an extension host: the web layer's namespaces plus `chrome.i18n`, bound to one generation
import type { ExtensionContext } from "vscode";

import type { ChromeI18nOptions } from "#chrome/shared/i18n.ts";
import type { HostContext } from "#web/core/host.ts";
import { createWebOn } from "#web/create.ts";
import type { WebOptions } from "#web/create.ts";
import { vscodeHost } from "#web/vscode-host.ts";

import { createChromeOn } from "./on.ts";

/** What `createChrome` can be configured with. */
export interface ChromeOptions extends WebOptions {
  /** The catalogs behind `chrome.i18n.getMessage`; from `defineI18n`'s options (`vscode-svelte/i18n`). */
  i18n?: ChromeI18nOptions;
}

/**
 * Chrome's extension APIs over VS Code. Call it in `activate`: listeners end with `context.subscriptions`, while
 * alarms and session storage live on, and tell the next generation's listeners.
 * @example
 * const chrome = createChrome({ context });
 * chrome.alarms.onAlarm.addListener(({ name }) => console.log(name));
 */
export function createChrome({ context, i18n, ...options }: { context: ExtensionContext } & ChromeOptions) {
  const hostContext: HostContext = context;
  return createChromeOn({
    web: createWebOn({
      host: vscodeHost(context.extensionUri),
      context: hostContext,
      options
    }),
    i18n
  });
}
