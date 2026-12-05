// `vscode-svelte/web/page`: call it once in a page whose host runs `web.serveWebview`
import { createPageApis } from "./client.ts";
import { connectHost } from "./host.ts";

export { connectHost } from "./host.ts";
export type { PageHost } from "./host.ts";

let apis: ReturnType<typeof createPageApis> | undefined;

/**
 * The web APIs a webview blocks, answered by the host within its allowance.
 * @example
 * const { showSaveFilePicker } = connectWeb();
 */
export function connectWeb() {
  if (apis === undefined) {
    const { postMessage, onMessage } = connectHost();
    apis = createPageApis({
      post: postMessage,
      onMessage
    });
  }

  return apis;
}
