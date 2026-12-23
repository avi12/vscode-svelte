import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

import { activateInNode, activateInWeb, buildFixture, extensionFixture } from "#testing/build/built-extension.ts";

const NOTE = "hello from a file\n";
/** Reads a file beside a module of a deeper folder than the bundle's. */
const READER = [
  'import { readFileSync } from "node:fs";',
  'export const read = () => readFileSync(new URL("./a%20note.txt", import.meta.url), "utf8");',
  'export const resolved = () => readFileSync(new URL(import.meta.resolve("./a note.txt")), "utf8");',
  ""
].join("\n");

for (const main of ["dist/extension.cjs", "dist/extension.mjs"]) {
  test(`${main} finds a file its module names by import.meta.url, with the sources gone`, async context => {
    const root = extensionFixture({
      context,
      manifest: {
        main,
        browser: undefined
      },
      files: {
        "lib/deep/a note.txt": NOTE,
        "lib/deep/read.ts": READER,
        "entrypoints/main.ts": [
          'import { read, resolved } from "../lib/deep/read.ts";',
          "export default {",
          '  kind: "extension",',
          "  activate: () => [",
          "    read(),",
          "    resolved(),",
          "    import.meta.url,",
          "    import.meta.dirname,",
          '    import.meta.resolve("node:path"),',
          '    import.meta.resolve("path"),',
          "    new URL(import.meta.resolve(`./${'x'}.txt`)).pathname.split('/').at(-1),",
          '    String(new URL("./made-later.txt", import.meta.url))',
          "  ]",
          "};",
          ""
        ].join("\n")
      }
    });
    await buildFixture({ root });
    rmSync(path.join(root, "lib"), { recursive: true });
    const { href } = pathToFileURL(path.join(root, main));
    assert.deepEqual(
      await activateInNode({
        root,
        file: main
      }),
      {
        value: [
          NOTE,
          NOTE,
          href,
          path.join(root, "dist"),
          "node:path",
          "node:path",
          "x.txt",
          new URL("./made-later.txt", href).href
        ],
        errors: []
      }
    );
    assert.equal(readdirSync(path.join(root, "dist", "assets")).length, 1);
  });
}

test("in the web bundle import.meta.url is a valid URL, and an asset is part of the script", async context => {
  const root = extensionFixture({
    context,
    files: {
      "lib/note.txt": NOTE,
      "node_modules/asks-first/package.json": '{ "name": "asks-first", "type": "module", "exports": "./index.js" }',
      "node_modules/asks-first/index.js": 'export const folder = import.meta.dirname ?? "a browser";\n',
      "entrypoints/main.web.ts": [
        'import { folder } from "asks-first";',
        "export default {",
        '  kind: "extension",',
        "  activate: () => [",
        "    folder,",
        "    import.meta.url,",
        '    new URL("../lib/note.txt", import.meta.url).href',
        "  ]",
        "};",
        ""
      ].join("\n"),
      "entrypoints/main.node.ts": 'export default { kind: "extension", activate() {} };\n'
    }
  });
  await buildFixture({ root });
  assert.deepEqual(await activateInWeb(root), {
    value: [
      "a browser",
      "file:///dist/web/extension.cjs",
      `data:text/plain;base64,${Buffer.from(NOTE).toString("base64")}`
    ],
    errors: []
  });
});

test("a path of import.meta in the web bundle stops the build and says what to use", async context => {
  for (const property of ["dirname", "filename", 'resolve("./x")']) {
    const root = extensionFixture({
      context,
      files: {
        "entrypoints/main.ts": `export default { kind: "extension", activate: () => import.meta.${property} };\n`
      }
    });
    await assert.rejects(
      buildFixture({ root }),
      new RegExp(
        String.raw`entrypoints/main\.ts reads import\.meta\.${property.slice(0, 7)}.*context\.extensionUri`,
        "su"
      )
    );
  }
});

test("declarations are read with each module's own import.meta, and from an import() at its top level", async context => {
  const root = extensionFixture({
    context,
    manifest: {
      browser: undefined
    },
    files: {
      "lib/deep/a note.txt": NOTE,
      "lib/deep/read.ts": READER,
      "entrypoints/main.ts": [
        'import path from "node:path";',
        'import { read } from "../lib/deep/read.ts";',
        'const os = import("node:os");',
        "const { EOL } = require('node:os');",
        "export default {",
        '  kind: "command",',
        '  command: "fixture.show",',
        "  title: `${read().trim()} ${path.basename(import.meta.dirname)} ${path.basename(import.meta.filename)}`,",
        "  category: [import.meta.url, import.meta.resolve('./x')].map(url => url.split('/').at(-1)).join(' '),",
        "  execute: async () => [(await os).EOL, EOL]",
        "};",
        ""
      ].join("\n")
    }
  });
  const printed = context.mock.method(process, "emitWarning");
  const { warnings } = await buildFixture({ root });
  assert.equal(printed.mock.callCount(), 0);
  assert.deepEqual(warnings, []);
  const { contributes } = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  assert.deepEqual(contributes.commands, [
    {
      command: "fixture.show",
      title: "hello from a file entrypoints main.ts",
      category: "main.ts x"
    }
  ]);
  assert.ok(existsSync(path.join(root, "dist", "assets")));
});
