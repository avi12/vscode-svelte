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

test("the file of a url() with modifiers ships, from an imported stylesheet and a public one too", async context => {
  const { names, read } = await builtPages({
    context,
    files: {
      "public/logo.svg": "<svg/>",
      [MAIN]: 'import "./panel.css";\n',
      "entrypoints/panel/panel.css": [
        '@import "./parts/part.css";',
        '.a { background: url("./own.svg" cross-origin(anonymous)) }',
        '.b { background: url("/logo.svg" referrer-policy(no-referrer)) }',
        '.c { background: url("https://example.com/remote.svg" cross-origin(anonymous)) }'
      ].join("\n"),
      "entrypoints/panel/own.svg": "<svg id='own'/>",
      "entrypoints/panel/parts/part.css": ".d { background: url('./part.svg#icon' cross-origin(anonymous)) }\n",
      "entrypoints/panel/parts/part.svg": "<svg id='part'/>"
    }
  });
  const built = read("panel.css");
  const [own = "", part = ""] = ["own-", "part-"].map(start => names.find(name => name.startsWith(start)));
  assert.equal(read(own), "<svg id='own'/>");
  assert.equal(read(part), "<svg id='part'/>");
  assert.ok(built.includes(`url("./${own}" cross-origin(anonymous))`), built);
  assert.ok(built.includes(`url('./${part}#icon' cross-origin(anonymous))`), built);
  assert.ok(built.includes('url("./logo.svg" referrer-policy(no-referrer))'), built);
  assert.ok(built.includes('url("https://example.com/remote.svg" cross-origin(anonymous))'), built);
});

test("a remote stylesheet comes before the rules of every part of a page, and the build says it never loads", async context => {
  const remote = '@import url("https://example.com/fonts.css?family=A;B");';
  const shared = "entrypoints/shared.ts";
  const warned = context.mock.method(console, "warn", () => {});
  const { read } = await builtPages({
    context,
    files: {
      [MAIN]: 'import "../shared.ts";\nimport "./panel.css";\n',
      "entrypoints/other/main.ts": 'import "../shared.ts";\n',
      [shared]: 'import "./shared.css";\nconsole.log("shared");\n',
      "entrypoints/shared.css": ".shared { color: red }\n",
      "entrypoints/panel/panel.css": `${remote}\n.own { color: red }\n`
    }
  });
  const built = read("panel.css");
  assert.ok(built.startsWith(remote), built);
  assert.match(built, /\.shared\b[^]*\.own\b/u);
  const [warning] = warned.mock.calls.map(({ arguments: [text] }) => String(text));
  assert.match(
    warning ?? "",
    /panel\.css imports https:\/\/example\.com\/fonts\.css\?family=A;B, which a webview never/u
  );
});
