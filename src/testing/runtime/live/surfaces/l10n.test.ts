import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";

import { POLL_MILLISECONDS as POLL } from "#runtime/companions/poll-file.ts";
import { createL10n } from "#runtime/live/extensions/l10n.ts";

const LANGUAGE = "pt-br";

function fixture(bundle?: object) {
  const root = mkdtempSync(path.join(tmpdir(), "l10n-"));
  const file = path.join(root, "l10n", `bundle.l10n.${LANGUAGE}.json`);
  mkdirSync(path.dirname(file));
  writeFileSync(path.join(root, "package.json"), JSON.stringify({ l10n: "./l10n" }));
  function write(contents: object) {
    writeFileSync(file, JSON.stringify(contents));
  }

  if (bundle) {
    write(bundle);
  }

  function open(language = LANGUAGE) {
    return createL10n({
      vscode: {
        env: {
          language
        },
        Uri: {
          file: (found: string) => found
        }
      },
      root,
      log: message => assert.fail(message)
    });
  }
  return {
    file,
    write,
    open,
    remove: () =>
      rmSync(root, {
        recursive: true,
        force: true
      })
  };
}

test("every overload of t translates and fills placeholders as VS Code does", () => {
  const files = fixture({
    "Hi {0} and {1}": "Oi {1} e {0}",
    "Hi {name}": "Oi {name}",
    "Open/verb": "Abrir",
    "Open {0}/verbmenu": "Abra {0}",
    Empty: ""
  });
  const translate = files.open()?.api.t ?? assert.fail("no namespace");

  assert.equal(translate("Hi {0} and {1}", "a", 2), "Oi 2 e a");
  assert.equal(translate("Hi {0} and {1}", false), "Oi {1} e false");
  assert.equal(translate("Hi {0} and {1}", ["a", "b"]), "Oi b e a");
  assert.equal(translate("Hi {name}", { name: "Ana" }), "Oi Ana");
  assert.equal(translate("Hi {name}"), "Oi {name}");
  assert.equal(translate("Hi {name}", null), "Oi {name}");
  assert.equal(translate("Missing {0} {x}", 0), "Missing 0 {x}");
  assert.equal(
    translate({
      message: "Open",
      comment: "verb"
    }),
    "Abrir"
  );
  assert.equal(
    translate({
      message: "Open {0}",
      args: ["x"],
      comment: ["verb", "menu"]
    }),
    "Abra x"
  );
  assert.equal(
    translate({
      message: "Hi {name}",
      args: {
        name: "Bo"
      },
      comment: []
    }),
    "Oi Bo"
  );
  assert.equal(
    translate({
      message: "Open",
      comment: []
    }),
    "Open"
  );
  assert.equal(translate("Empty"), "");
  files.remove();
});

test("bundle and uri are the loaded bundle's, and nothing without one", () => {
  const files = fixture({ a: "b" });
  const loaded = files.open();
  assert.deepEqual(loaded?.api.bundle, { a: "b" });
  assert.equal(loaded?.api.uri, files.file);

  // No fallback to a parent locale, and English is left to VS Code
  const other = files.open("pt");
  assert.equal(other?.api.bundle, undefined);
  assert.equal(other?.api.uri, undefined);
  assert.equal(other?.api.t("a {0}", 1), "a 1");
  assert.equal(files.open("en"), undefined);
  files.remove();
});

test("a bundle added or edited is read anew", { timeout: 10_000 }, async () => {
  const files = fixture();
  const l10n = files.open() ?? assert.fail("no namespace");
  let changed = Promise.withResolvers<void>();
  const stop = l10n.watch(() => changed.resolve());
  assert.equal(l10n.api.t("a"), "a");
  // The poller takes the file's first stat asynchronously; a write before it is the file as it was
  await pause(POLL * 2);

  for (const translation of ["first", "second one"]) {
    changed = Promise.withResolvers<void>();
    files.write({ a: translation });
    await changed.promise;
    assert.equal(l10n.api.t("a"), translation);
  }

  stop();
  files.remove();
});
