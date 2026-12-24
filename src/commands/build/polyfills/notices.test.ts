// The licences of the packages in a finished file: with their code, once, and nowhere else
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { buildFixture, extensionFixture } from "#testing/build/built-extension.ts";
import { builtPages } from "#testing/build/built-pages.ts";
import { workerScriptIn } from "#testing/build/worker-script.ts";

const TEMPORAL = /^(?:"use strict";)?\/\*! Holds temporal-polyfill [\d.]+ and temporal-utils [\d.]+:$/gmu;
const FLOAT16 = /^\/\*! Holds @petamoriken\/float16 [\d.]+:$/gmu;
const PERMISSION = "The above copyright notice and this permission notice shall be included in all";

function count({ code, sign }: { code: string; sign: RegExp | string }) {
  return code.split(sign).length - 1;
}

test("a minified host bundle names each package it holds code of, with its licence", async context => {
  const root = extensionFixture({
    context,
    files: {
      "vite.config.ts": "export default { build: { minify: true } };",
      "entrypoints/main.ts": [
        "export default {",
        "  activate() {",
        "    return [Temporal.Now.instant(), Float16Array.of(1.5), Math.sumPrecise([1])];",
        "  }",
        "};",
        ""
      ].join("\n")
    },
    manifest: {
      browser: undefined
    }
  });
  context.mock.method(console, "log", () => {});
  await buildFixture({
    root,
    config: {
      vite: {
        host: "vite.config.ts"
      }
    }
  });
  const code = readFileSync(path.join(root, "dist/extension.cjs"), "utf8");
  assert.deepEqual(
    [TEMPORAL, FLOAT16, PERMISSION, "Adam Shaw", "Kenta Moriuchi"].map(sign =>
      count({
        code,
        sign
      })
    ),
    [1, 1, 2, 1, 1]
  );
});

test("so do a page's file and its worker, and what holds none stays without", async context => {
  const { names, read } = await builtPages({
    context,
    files: {
      "entrypoints/clock/main.ts": [
        'new Worker(new URL("./job.ts", import.meta.url));',
        "document.title = String(Temporal.Now.instant()) + Math.sumPrecise([1]);",
        ""
      ].join("\n"),
      "entrypoints/clock/job.ts": "postMessage(String(Temporal.Now.instant()));\n"
    }
  });
  const holding = names.filter(name => read(name).includes("PlainMonthDay"));
  assert.equal(holding.length, 2, holding.join(", "));
  for (const name of names) {
    const code = name.startsWith("job-") ? workerScriptIn(read(name)) : read(name);
    const expected = holding.includes(name) ? 1 : 0;
    assert.deepEqual(
      [TEMPORAL, PERMISSION].map(sign =>
        count({
          code,
          sign
        })
      ),
      [expected, expected],
      name
    );
  }
});
