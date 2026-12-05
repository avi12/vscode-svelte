import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";

import { i18nProblems, syncManifestTranslations } from "./catalog.ts";
import { defineI18n } from "./messages.ts";
import { formatMessage } from "./syntax/format.ts";
import { detectLanguage } from "./syntax/locale.ts";

const english = {
  greeting: {
    message: "Hello $NAME$, $1 new",
    placeholders: {
      name: {
        content: "$1"
      }
    }
  },
  price: {
    message: "Cost $$5"
  },
  title: {
    message: "Walk"
  }
};
const hebrew = {
  greeting: {
    message: "שלום $NAME$",
    placeholders: {
      name: {
        content: "$1"
      }
    }
  },
  title: {
    message: "הדרכה"
  }
};

describe("getMessage", () => {
  let locale = "he-IL";
  const i18n = defineI18n({
    catalogs: {
      en: english,
      he: hebrew
    },
    defaultLocale: "en",
    getLocale: () => locale
  });
  it("falls back xx_YY -> xx -> default, and follows a language change", () => {
    assert.equal(i18n.getMessage("title"), "הדרכה");
    assert.equal(i18n.getMessage("price"), "Cost $5");
    locale = "fr";
    assert.equal(i18n.getMessage("title"), "Walk");
  });
  it("fills placeholders and answers empty for a missing key", () => {
    assert.equal(
      formatMessage({
        entry: english.greeting,
        substitutions: ["Avi"]
      }),
      "Hello Avi, Avi new"
    );
    assert.equal(i18n.getMessage("@@bidi_dir"), "ltr");
    // @ts-expect-error a key outside the default catalog fails the type check
    const missing = i18n.getMessage("nope");
    assert.equal(missing, "");
    locale = "he";
    assert.equal(i18n.getMessage("@@bidi_dir"), "rtl");
    assert.equal(i18n.getMessage("@@bidi_start_edge"), "right");
  });
  it("detects scripts", () => {
    assert.equal(detectLanguage("שלום").languages[0]?.language, "he");
  });
});

describe("catalog checks", () => {
  const root = mkdtempSync(path.join(tmpdir(), "i18n-"));
  after(() =>
    rmSync(root, {
      recursive: true,
      force: true
    })
  );
  function setup({ heCatalog }: { heCatalog: object }) {
    for (const [locale, catalog] of [
      [
        "en",
        {
          a: {
            message: "A"
          },
          b: {
            message: "B"
          }
        }
      ],
      ["he", heCatalog]
    ] as const) {
      mkdirSync(path.join(root, "_locales", locale), { recursive: true });
      writeFileSync(path.join(root, "_locales", locale, "messages.json"), JSON.stringify(catalog));
    }
    writeFileSync(path.join(root, "package.json"), '{ "default_locale": "en", "displayName": "__MSG_a__" }');
  }
  it("reports a missing and an unused key", () => {
    setup({
      heCatalog: {
        a: {
          message: "א"
        }
      }
    });
    assert.deepEqual(
      i18nProblems(root)
        .map(({ locale, key, reason }) => `${locale}:${key}:${reason}`)
        .toSorted(),
      ["en:b:unused", "he:b:missing"]
    );
  });
  it("writes the nls files and rewrites the references", () => {
    setup({
      heCatalog: {
        a: {
          message: "א"
        },
        b: {
          message: "ב"
        }
      }
    });
    syncManifestTranslations(root);
    assert.equal(JSON.parse(readFileSync(path.join(root, "package.nls.he.json"), "utf8")).a, "א");
    assert.equal(JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).displayName, "%a%");
  });
});
