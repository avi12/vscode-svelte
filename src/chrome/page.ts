// `vscode-svelte/chrome/page`: `chrome.*` in a page whose host runs `serveChromePage`
import { createPageChrome } from "#chrome/page/create.ts";
import type { PageChromeOptions } from "#chrome/page/create.ts";
import { connectHost } from "#web/page/host.ts";

export type { PageChromeOptions } from "#chrome/page/create.ts";

/**
 * `chrome` for this page; `dispose()` ends its listeners, so call it when the component goes.
 * @example
 * const { chrome, dispose } = connectChrome({ id, extensionUrl });
 * onDestroy(dispose);
 */
export function connectChrome(options: PageChromeOptions) {
  const { postMessage, onMessage } = connectHost();
  return createPageChrome({
    link: {
      post: postMessage,
      onMessage
    },
    options
  });
}
