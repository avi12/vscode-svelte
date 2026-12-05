// The extension host's side: the IDE's language for `defineI18n`, and handing it to the pages
import { env } from "vscode";
import type { Webview } from "vscode";

import { UI_LANGUAGE_MESSAGE } from "./protocol.ts";

/** `getLocale` for `defineI18n` in the extension host: VS Code's display language, read at each call. */
export function vscodeLocale() {
  return env.language;
}

/** Tells a page the display language; call it when the page loads and again on `onDidChangeVisibility`. */
export function shareUiLanguage(webview: Webview) {
  return webview.postMessage({ [UI_LANGUAGE_MESSAGE]: env.language });
}
