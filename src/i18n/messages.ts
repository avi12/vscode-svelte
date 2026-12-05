import { formatMessage, hasTooManySubstitutions, toSubstitutions } from "./syntax/format.ts";
import type { Catalog } from "./syntax/format.ts";
import { fallbackChain, normalizeLocale, toLanguageTag } from "./syntax/locale.ts";
import { predefinedMessages } from "./syntax/predefined.ts";

/** What {@link defineI18n} needs. */
export interface I18nOptions<Catalogs extends Record<string, Catalog>, Default extends keyof Catalogs & string> {
  /** Each locale's `messages.json`, by locale (`en`, `he`, `pt_BR`); import the files, so a key is type-checked. */
  catalogs: Catalogs;
  /** `default_locale`: the catalog the others fall back to, and the source of the typed keys. */
  defaultLocale: Default;
  /** The UI language now (the IDE's). Read on every call, so a language change is picked up. */
  getLocale?: () => string;
  /** The locales the user accepts, most wanted first; the UI language when left out. */
  getAcceptLanguages?: () => readonly string[];
  /** The extension's id, for `@@extension_id`. */
  extensionId?: string;
}

/**
 * chrome.i18n over `_locales/<locale>/messages.json` catalogs. `getMessage` falls back xx_YY -> xx -> default and
 * answers "" for a key nobody has, like Chrome; a key outside the default catalog fails the type check.
 * @example
 * const i18n = defineI18n({ catalogs: { en, he }, defaultLocale: "en" });
 * i18n.getMessage("greeting", "Avi");
 */
export function defineI18n<Catalogs extends Record<string, Catalog>, Default extends keyof Catalogs & string>({
  catalogs,
  defaultLocale,
  getLocale = () => Intl.DateTimeFormat().resolvedOptions().locale,
  getAcceptLanguages,
  extensionId = ""
}: I18nOptions<Catalogs, Default>) {
  const byLocale = new Map(
    Object.entries(catalogs).map(([locale, catalog]) => [
      normalizeLocale(locale),
      new Map(Object.entries(catalog).map(([name, entry]) => [name.toLowerCase(), entry]))
    ])
  );
  function getUILanguage() {
    return toLanguageTag(getLocale());
  }

  function getMessage(
    name: (keyof Catalogs[Default] & string) | `@@${string}`,
    substitutions?: string | readonly string[]
  ) {
    const locale = normalizeLocale(getLocale());
    const predefined: Record<string, string> = predefinedMessages({
      locale,
      extensionId
    });
    const known = predefined[name.toLowerCase()];
    if (known !== undefined) {
      return known;
    }

    const list = toSubstitutions(substitutions);
    if (hasTooManySubstitutions(list)) {
      return "";
    }

    for (const candidate of fallbackChain({
      locale,
      defaultLocale
    })) {
      const entry = byLocale.get(candidate)?.get(name.toLowerCase());
      if (entry !== undefined) {
        return formatMessage({
          entry,
          substitutions: list
        });
      }
    }

    return "";
  }

  return {
    getMessage,
    getUILanguage,
    getAcceptLanguages: () => (getAcceptLanguages?.() ?? [getLocale()]).map(toLanguageTag)
  };
}
