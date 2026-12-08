// @ts-check
// The manifest's `%key%` texts as VS Code would show them: from the translations of the window's language, else of the
// default one
"use strict";

/** A manifest text VS Code translates, which it does only as a whole string. */
const PLACEHOLDER = /^%(.+)%$/u;

/** @typedef {Record<string, Record<string, unknown>>} Translations The messages by locale, the default under `""` */

/**
 * The messages of `language`, with those of its base language and the default one behind them.
 * @param {{ translations: Translations | undefined, language: string | undefined }} parts
 */
function messagesFor({ translations = {}, language = "" }) {
  const locale = language.toLowerCase();
  const [base = ""] = locale.split("-");
  return Object.assign({}, translations[""], translations[base], translations[locale]);
}

/**
 * `value` with every `%key%` translated; one without a message leaves its entry out, so what is there stays.
 * @param {{ value: unknown, messages: Record<string, unknown> }} given
 * @returns {unknown}
 */
function translate({ value, messages }) {
  if (typeof value === "string") {
    const [, key] = PLACEHOLDER.exec(value) ?? [];
    if (key === undefined) {
      return value;
    }

    const message = messages[key];
    return typeof message === "string" ? message : Object(message).message;
  }

  if (Array.isArray(value)) {
    return value.map(entry =>
      translate({
        value: entry,
        messages
      })
    );
  }

  if (typeof value !== "object" || value === null) {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value)
      .map(([key, entry]) => [
        key,
        translate({
          value: entry,
          messages
        })
      ])
      .filter(([, entry]) => entry !== undefined)
  );
}

module.exports = {
  messagesFor,
  translate
};
