import assert from "node:assert/strict";
import { test } from "node:test";

import { builtPages } from "#testing/build/built-pages.ts";

const REFUSED = "@scope (.c) to (.d) { > p { color: red } }";
/** Valid CSS that the minifier drops, reorders or lowers wrongly, and a rule that it refuses. */
const SHEET = [
  ".a { color: light-dark(red, blue); transition: display 1s; transition-behavior: allow-discrete }",
  "p:dir(rtl) { color: red }",
  ".b { padding: calc(4px - 8px) }",
  REFUSED
];
const MAIN = "entrypoints/panel/main.ts";
const MINIFIED_CONFIG = "export default { build: { cssMinify: true } };\n";

test("a page's CSS is built as it was written", async context => {
  const { read } = await builtPages({
    context,
    files: {
      [MAIN]: 'import "./panel.css";\n',
      "entrypoints/panel/panel.css": SHEET.join("\n")
    }
  });
  const built = read("panel.css");
  for (const rule of SHEET) {
    assert.ok(built.includes(rule), rule);
  }
});

test("a project that turns the CSS minifier on has it compile for the oldest webview engine", async context => {
  const { read } = await builtPages({
    context,
    files: {
      "vite.config.ts": MINIFIED_CONFIG,
      [MAIN]: 'import "./panel.css";\n',
      "entrypoints/panel/panel.css": [
        ".a { color: light-dark(red, blue) }",
        "p:dir(rtl) { color: red }",
        ".s { animation: grow linear; animation-timeline: scroll() }"
      ].join("\n")
    }
  });
  const built = read("panel.css");
  assert.match(built, /light-dark\(red,\s*(?:blue|#00f)\)/u);
  assert.match(built, /p:dir\(rtl\)/u);
  assert.match(built, /animation-timeline:\s*scroll\(\)/u);
});

test("an error of the CSS minifier names the stylesheet and the option", async context => {
  await assert.rejects(
    builtPages({
      context,
      files: {
        "vite.config.ts": MINIFIED_CONFIG,
        [MAIN]: 'import "./good.css";\nimport "./bad.css";\n',
        "entrypoints/panel/good.css": ".a { color: red }\n",
        "entrypoints/panel/bad.css": `.b { color: red }\n${REFUSED}\n`
      }
    }),
    ({ message }: Error) => {
      assert.match(message, /^The CSS minifier refuses entrypoints\/panel\/bad\.css: .*Invalid empty selector/u);
      assert.ok(message.includes(REFUSED));
      assert.match(message, /build\.cssMinify/u);
      return true;
    }
  );
});
