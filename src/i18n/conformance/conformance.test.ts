import assert from "node:assert/strict";
import test from "node:test";

import { defineI18n } from "#i18n/messages.ts";
import { detectLanguage } from "#i18n/syntax/locale.ts";

import { CATALOGS, DETECT_CASES, EXTENSION_ID, MESSAGE_CASES, UI_LANGUAGE_CASES } from "./conformance.cases.ts";

let uiLanguage = "en";
const i18n = defineI18n({
  catalogs: CATALOGS,
  defaultLocale: "en",
  getLocale: () => uiLanguage,
  extensionId: EXTENSION_ID
});

const anyName: { getMessage(name: string, substitutions?: string | readonly string[]): string } = i18n;

for (const [title, locale, name, substitutions, expected] of MESSAGE_CASES) {
  test(`chrome.i18n conformance: ${title}`, () => {
    uiLanguage = locale;
    assert.equal(anyName.getMessage(name, substitutions), expected);
  });
}

for (const [given, expected] of UI_LANGUAGE_CASES) {
  test(`chrome.i18n conformance: getUILanguage after ${given}`, () => {
    uiLanguage = given;
    assert.equal(i18n.getUILanguage(), expected);
    assert.deepEqual(i18n.getAcceptLanguages(), [expected]);
  });
}

for (const [text, language] of DETECT_CASES) {
  test(`chrome.i18n conformance: detectLanguage of ${language}`, () => {
    assert.equal(detectLanguage(text).languages[0]?.language, language);
  });
}
