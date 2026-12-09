// `chrome.i18n` over the repository's `defineI18n`, which already mirrors Chrome's `getMessage`
import { defineI18n } from "#i18n/messages.ts";
import type { I18nOptions } from "#i18n/messages.ts";
import type { Catalog } from "#i18n/syntax/format.ts";
import { detectLanguage } from "#i18n/syntax/locale.ts";

/** `defineI18n`'s options, whatever the catalogs. */
export type ChromeI18nOptions = I18nOptions<Record<string, Catalog>, string>;

const EMPTY: ChromeI18nOptions = {
  catalogs: {
    en: {}
  },
  defaultLocale: "en"
};

/** `chrome.i18n`: with no catalogs `getMessage` answers "", like Chrome for a key nobody has. */
export function createChromeI18n(options: ChromeI18nOptions | undefined) {
  const { getMessage, getUILanguage, getAcceptLanguages } = defineI18n(options ?? EMPTY);
  return {
    getMessage: (name: string, substitutions?: string | readonly string[]) => getMessage(name, substitutions),
    getUILanguage,
    async getAcceptLanguages() {
      return getAcceptLanguages();
    },
    detectLanguage
  };
}
