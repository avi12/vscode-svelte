// Locale names, the fallback chain xx_YY -> xx -> default, direction and script-based language detection

/** `en-US` and `en_US` are the same locale; chrome.i18n spells it with an underscore. */
export function normalizeLocale(locale: string) {
  const [language = "", region] = locale.replaceAll("-", "_").split("_");
  return region === undefined ? language.toLowerCase() : `${language.toLowerCase()}_${region.toUpperCase()}`;
}

/** The BCP 47 tag of a locale, which `getUILanguage` and `getAcceptLanguages` answer: `en-US`, `he`. */
export function toLanguageTag(locale: string) {
  return normalizeLocale(locale).replace("_", "-");
}

/** The locales to look a message up in, most specific first, ending with the default. */
export function fallbackChain({ locale, defaultLocale }: { locale: string; defaultLocale: string }) {
  const full = normalizeLocale(locale);
  const [language = full] = full.split("_");
  return [...new Set([full, language, normalizeLocale(defaultLocale)])];
}

const RTL_LANGUAGES = new Set(["ar", "he", "fa", "ur", "yi", "ps", "sd", "ug", "dv", "ckb"]);

/** Whether `locale` is written right to left. */
export function isRightToLeft(locale: string) {
  return RTL_LANGUAGES.has(normalizeLocale(locale).split("_")[0] ?? "");
}

const SCRIPTS: readonly (readonly [string, RegExp])[] = [
  ["he", /\p{Script=Hebrew}/gu],
  ["ar", /\p{Script=Arabic}/gu],
  ["ru", /\p{Script=Cyrillic}/gu],
  ["el", /\p{Script=Greek}/gu],
  ["ja", /[\p{Script=Hiragana}\p{Script=Katakana}]/gu],
  ["zh", /\p{Script=Han}/gu],
  ["ko", /\p{Script=Hangul}/gu],
  ["th", /\p{Script=Thai}/gu],
  ["hi", /\p{Script=Devanagari}/gu],
  ["en", /\p{Script=Latin}/gu]
];
const AMBIGUOUS_SCRIPTS = new Set(["en", "ru", "ar"]);
const PERCENT = 100;

/**
 * Guesses the languages of `text` from its scripts, in the result shape of `chrome.i18n.detectLanguage`. A script
 * many languages share (Latin, Cyrillic, Arabic) is reported as its commonest language and never as reliable.
 * @example detectLanguage("שלום") // { isReliable: true, languages: [{ language: "he", percentage: 100 }] }
 */
export function detectLanguage(text: string) {
  const counts = SCRIPTS.map(([language, pattern]) => ({
    language,
    count: text.match(pattern)?.length ?? 0
  })).filter(({ count }) => count > 0);
  const total = counts.reduce((sum, { count }) => sum + count, 0);
  const languages = counts
    .map(({ language, count }) => ({
      language,
      percentage: Math.round((count / total) * PERCENT)
    }))
    .toSorted((first, second) => second.percentage - first.percentage);
  const [top] = languages;
  return {
    isReliable: top !== undefined && !AMBIGUOUS_SCRIPTS.has(top.language),
    languages
  };
}
