import { defineI18n } from "./messages.ts";
// `vscode-svelte/i18n`: chrome.i18n for an extension host and its pages
import { detectLanguage } from "./syntax/locale.ts";

export { defineI18n };
export type { Catalog, MessageEntry } from "./syntax/format.ts";

/** The functions of chrome.i18n that need no catalog; the rest come from {@link defineI18n}. */
export const i18n = { detectLanguage };
