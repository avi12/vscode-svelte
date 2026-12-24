import assert from "node:assert/strict";
import { test } from "node:test";

import { builtPages } from "#testing/build/built-pages.ts";

test("a page's sheets are in the order it imports them, also those that other pages share", async context => {
  const { read } = await builtPages({
    context,
    files: {
      "entrypoints/one/main.ts": 'import "../tokens.css";\nimport "../theme.css";\nimport "./own.css";\n',
      "entrypoints/two/main.ts": 'import "../tokens.css";\nimport "../theme.css";\n',
      "entrypoints/three/main.ts": 'import "../theme.css";\nimport "../late.css";\nimport "./own.css";\n',
      "entrypoints/four/main.ts": 'import "./own.css";\nimport "../late.css";\n',
      "entrypoints/tokens.css": "@layer base, ui;\n@layer base { .tokens { padding: 0 } }\n",
      "entrypoints/theme.css": "@layer ui { .theme { padding: 8px } }\n",
      "entrypoints/late.css": ".late { margin: 0 }\n",
      "entrypoints/one/own.css": ".own { margin: 0 }\n",
      "entrypoints/three/own.css": ".own { margin: 0 }\n",
      "entrypoints/four/own.css": ".own { margin: 0 }\n"
    }
  });
  assert.match(read("one.css"), /@layer base, ui;[^]*\.tokens[^]*\.theme[^]*\.own/u);
  assert.match(read("two.css"), /@layer base, ui;[^]*\.tokens[^]*\.theme/u);
  assert.match(read("three.css"), /\.theme[^]*\.late[^]*\.own/u);
  assert.match(read("four.css"), /\.own[^]*\.late/u);
});

test("a page's own sheets stay on both sides of a shared one, whose rules the last of them overrides", async context => {
  for (const config of ["{}", "{ cssCodeSplit: false }"]) {
    const { names, read } = await builtPages({
      context,
      files: {
        "vite.config.ts": `export default { build: ${config} };\n`,
        "entrypoints/one/main.ts": 'import "./first.css";\nimport "../mid.css";\nimport "./last.css";\n',
        "entrypoints/two/main.ts": 'import "../mid.css";\nimport "./own.css";\nimport "../end.css";\n',
        "entrypoints/three/main.ts": 'import "../mid.css";\nimport "../end.css";\n',
        "entrypoints/mid.css": ".mid { padding: 8px }\n",
        "entrypoints/end.css": ".end { padding: 9px }\n",
        "entrypoints/one/first.css": ".first { padding: 1px }\n",
        "entrypoints/one/last.css": ".last { padding: 2px }\n",
        "entrypoints/two/own.css": ".own { padding: 3px }\n"
      }
    });
    assert.match(read("one.css"), /\.first[^]*\.mid[^]*\.last/u);
    assert.match(read("two.css"), /\.mid[^]*\.own[^]*\.end/u);
    for (const name of names.filter(file => file.endsWith(".css"))) {
      assert.doesNotMatch(read(name), /vscode-svelte-sheet/u);
    }
  }
});

test("a part loaded later does not bring a sheet that the page has again", async context => {
  const { names, read } = await builtPages({
    context,
    files: {
      "entrypoints/one/main.ts": [
        'import { button } from "../button.ts";',
        'import "./page.css";',
        'const { lazy } = await import("../lazy.ts");',
        "document.title = button + lazy;",
        ""
      ].join("\n"),
      "entrypoints/two/main.ts": 'const { lazy } = await import("../lazy.ts");\ndocument.title = lazy;\n',
      "entrypoints/three/main.ts": 'import { button } from "../button.ts";\ndocument.title = button;\n',
      "entrypoints/button.ts": 'import "./button.css";\nexport const button: string = "button";\n',
      "entrypoints/lazy.ts": 'import { button } from "./button.ts";\nexport const lazy: string = `lazy ${button}`;\n',
      "entrypoints/button.css": ".button { padding: 8px }\n",
      "entrypoints/one/page.css": ".button { padding: 20px }\n"
    }
  });
  const shared = names.find(name => /^button-.*\.css$/u.test(name));
  assert.ok(shared, String(names));
  // Vite sees the page's link to it, and adds none; one that is disabled loads nothing
  const mark = `for (const file of ["${shared}"]) {`;
  assert.ok(read("one.js").includes(mark), read("one.js"));
  assert.match(read("one.js"), /link\.disabled = true/u);
  assert.ok(read("two.js").includes(shared));
  assert.doesNotMatch(read("two.js") + read("three.js"), /link\.disabled/u);
});

test("a stylesheet that one page imports ships for the script that takes its address", async context => {
  const { names, read } = await builtPages({
    context,
    files: {
      "entrypoints/one/main.ts": 'import "../theme.css";\n',
      "entrypoints/two/main.ts": 'import href from "../theme.css?url";\ndocument.title = href;\n',
      "entrypoints/theme.css": ".theme { margin: 0 }\n"
    }
  });
  const [, file = ""] = /["'`](?:\.\/)?(?<file>[\w-]+\.css)["'`]/u.exec(read("two.js")) ?? [];
  assert.ok(names.includes(file), `${file} of ${names}`);
  assert.match(read(file), /\.theme/u);
});

test("a page's sheet finds its files wherever the project's config puts the assets", async context => {
  for (const names of ['"assets/[name][extname]"', "({ names: [name] }) => `assets/${name}`"]) {
    const { read } = await builtPages({
      context,
      files: {
        "vite.config.ts": `export default { build: { rolldownOptions: { output: { assetFileNames: ${names} } } } };\n`,
        "entrypoints/panel/main.ts": 'import "./panel.css";\n',
        "entrypoints/panel/panel.css": '.a { background: url("./pic.svg") }\n',
        "entrypoints/panel/pic.svg": "<svg/>"
      }
    });
    assert.match(read("panel.css"), /url\((?:"|')?(?:\.\/)?assets\/pic\.svg/u);
    assert.equal(read("assets/pic.svg"), "<svg/>");
  }
});
