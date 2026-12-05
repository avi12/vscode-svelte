// `vscode-svelte/web/page`: call it once in a page whose host runs `web.serveWebview`
import { createPageApis } from "./client.ts";
import { connectHost } from "./host.ts";

export { connectHost } from "./host.ts";
// The enums VS Code's API answers with, for a page that reads them through `vscode-svelte/window`
export {
  ColorThemeKind,
  ConfigurationTarget,
  FileType,
  ProgressLocation,
  QuickPickItemKind,
  UIKind
} from "#webview/window/schema/names.ts";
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
