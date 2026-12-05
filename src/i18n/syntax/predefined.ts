import { isRightToLeft } from "./locale.ts";

/** chrome.i18n's `@@` messages as values: `getMessage("@@bidi_dir")` and the others. */
export function predefinedMessages({ locale, extensionId }: { locale: string; extensionId: string }) {
  const isRtl = isRightToLeft(locale);
  return {
    "@@ui_locale": locale,
    "@@bidi_dir": isRtl ? "rtl" : "ltr",
    "@@bidi_reversed_dir": isRtl ? "ltr" : "rtl",
    "@@bidi_start_edge": isRtl ? "right" : "left",
    "@@bidi_end_edge": isRtl ? "left" : "right",
    "@@extension_id": extensionId
  };
}
