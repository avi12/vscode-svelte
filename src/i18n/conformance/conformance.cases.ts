// The chrome.i18n cases that winui-svelte, intellij-svelte and vscode-svelte all pass: this file is byte-identical in
// the three (src/chrome/i18n, src/i18n, src/i18n), so a change here is made in all of them. Each repo's test builds
// its own `chrome.i18n` over CATALOGS and checks every case.

/** The `messages.json` of each locale folder; `en` is the `default_locale`. */
export const CATALOGS = {
  en: {
    hello: {
      message: "Hello"
    },
    greet: {
      message: "Hi $1, you have $COUNT$ items, $$5",
      placeholders: {
        count: {
          content: "$2"
        }
      }
    },
    nine: {
      message: "$1$2$3$4$5$6$7$8$9"
    },
    dollars: {
      message: "Cost: $$1, $0, $name"
    },
    twice: {
      message: "$Count$-$count$",
      placeholders: {
        Count: {
          content: "$1"
        }
      }
    },
    undeclared: {
      message: "[$nope$]"
    },
    onlyEnglish: {
      message: "English only"
    },
    MixedCase: {
      message: "Mixed"
    }
  },
  pt: {
    hello: {
      message: "Ola"
    }
  },
  ["pt_BR"]: {
    hello: {
      message: "Oi"
    }
  }
} as const;

/** What `getMessage` answers: the title, the UI language, the name, the substitutions and the text. */
export const MESSAGE_CASES: readonly (readonly [
  title: string,
  locale: string,
  name: string,
  substitutions: string | readonly string[] | undefined,
  expected: string
])[] = [
  ["exact locale", "pt-BR", "hello", undefined, "Oi"],
  ["locale in folder spelling", "pt_BR", "hello", undefined, "Oi"],
  ["locale in the wrong case", "pt-br", "hello", undefined, "Oi"],
  ["language when the region has no catalog", "pt-PT", "hello", undefined, "Ola"],
  ["default locale for an unknown language", "fr-FR", "hello", undefined, "Hello"],
  ["default locale for a key the locale lacks", "pt-BR", "onlyEnglish", undefined, "English only"],
  ["a missing key is an empty string", "en", "nope", undefined, ""],
  ["names are case-insensitive", "en", "HELLO", undefined, "Hello"],
  ["a name with capitals is found", "en", "mixedcase", undefined, "Mixed"],
  ["placeholders and $$", "en", "greet", ["Avi", "3"], "Hi Avi, you have 3 items, $5"],
  ["one string fills $1", "en", "greet", "Avi", "Hi Avi, you have  items, $5"],
  ["no substitutions leave slots empty", "en", "greet", undefined, "Hi , you have  items, $5"],
  ["nine substitutions", "en", "nine", ["1", "2", "3", "4", "5", "6", "7", "8", "9"], "123456789"],
  ["ten substitutions are too many", "en", "nine", ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"], ""],
  ["$0 and a bare $name stay as written", "en", "dollars", undefined, "Cost: $1, $0, $name"],
  ["placeholder names ignore case", "en", "twice", "x", "x-x"],
  ["an undeclared placeholder is empty", "en", "undeclared", undefined, "[]"],
  ["@@ui_locale uses the folder spelling", "pt-BR", "@@ui_locale", undefined, "pt_BR"],
  ["@@ names ignore case", "pt-BR", "@@UI_LOCALE", undefined, "pt_BR"],
  ["@@bidi_dir ltr", "en", "@@bidi_dir", undefined, "ltr"],
  ["@@bidi_dir rtl", "he", "@@bidi_dir", undefined, "rtl"],
  ["@@bidi_reversed_dir", "he", "@@bidi_reversed_dir", undefined, "ltr"],
  ["@@bidi_start_edge ltr", "en", "@@bidi_start_edge", undefined, "left"],
  ["@@bidi_start_edge rtl", "he", "@@bidi_start_edge", undefined, "right"],
  ["@@bidi_end_edge rtl", "he", "@@bidi_end_edge", undefined, "left"],
  ["@@extension_id", "en", "@@extension_id", undefined, "the-id"]
];

/** The `extensionId` every implementation is made with. */
export const EXTENSION_ID = "the-id";

/** What `getUILanguage` answers: a BCP 47 tag, whatever spelling the host gave. */
export const UI_LANGUAGE_CASES: readonly (readonly [given: string, expected: string])[] = [
  ["en-US", "en-US"],
  ["pt_BR", "pt-BR"],
  ["he", "he"]
];

/** The language `detectLanguage` puts first for a text in a script that names one language. */
export const DETECT_CASES: readonly (readonly [text: string, language: string])[] = [
  ["שלום עולם", "he"],
  ["Привет, мир", "ru"],
  ["こんにちは", "ja"],
  ["你好世界", "zh"],
  ["안녕하세요", "ko"],
  ["สวัสดีชาวโลก", "th"],
  ["Γειά σου Κόσμε", "el"]
];
