// A page's side: the display language the host shares, for `defineI18n({ getLocale })` in the page
import { UI_LANGUAGE_MESSAGE } from "./protocol.ts";

let uiLanguage = typeof navigator === "undefined" ? "en" : navigator.language;
let isListening = false;
const listeners = new Set<(locale: string) => void>();

/** The display language now: the host's once it shared it, the browser's before. Pass it as `getLocale`. */
export function pageLocale() {
  listen();
  return uiLanguage;
}

/** Calls `callback` when the host shares a language that differs; returns what stops it. Re-render in it. */
export function onUiLanguage(callback: (locale: string) => void) {
  listen();
  listeners.add(callback);
  return () => listeners.delete(callback);
}

function listen() {
  if (isListening || typeof window === "undefined") {
    return;
  }

  isListening = true;
  window.addEventListener("message", ({ data }: MessageEvent<{ [UI_LANGUAGE_MESSAGE]?: unknown } | null>) => {
    const locale = data?.[UI_LANGUAGE_MESSAGE];
    if (typeof locale !== "string" || locale === uiLanguage) {
      return;
    }

    uiLanguage = locale;
    for (const listener of listeners) {
      listener(locale);
    }
  });
}
