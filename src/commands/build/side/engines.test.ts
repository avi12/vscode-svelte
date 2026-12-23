import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

import { buildFixture, extensionFixture } from "#testing/build/built-extension.ts";

const NOTE = "beside the module\n";
const FILES = {
  "data/note.txt": NOTE,
  "lib/polyfill.ts": 'Reflect.set(globalThis, "polyfilled", true);\n'
};
const POLYFILLED = 'import "../lib/polyfill.ts";\nconst own = Reflect.get(globalThis, "polyfilled");\n';

test("a preview's stylesheet keeps the CSS that the oldest engine reads", async context => {
  const color = "color: light-dark(red, blue)";
  const root = extensionFixture({
    context,
    manifest: {
      main: undefined,
      browser: undefined,
      contributes: {
        "markdown.previewScripts": ["./out/preview/math.js"],
        "markdown.previewStyles": ["./out/preview/math.css"]
      }
    },
    files: {
      "entrypoints/math.css": `.a { ${color} }\n`,
      "entrypoints/math.preview.ts": 'import "./math.css";\n'
    }
  });
  await buildFixture({ root });
  assert.ok(readFileSync(path.join(root, "out/preview/math.css"), "utf8").includes(color));
});

test("a server keeps the project's own polyfill and finds the file its module names", async context => {
  const root = extensionFixture({
    context,
    manifest: {
      browser: undefined,
      sideEffects: false
    },
    files: {
      ...FILES,
      "entrypoints/lint.server.ts": [
        'import { readFileSync } from "node:fs";',
        POLYFILLED,
        'const note = readFileSync(new URL("../data/note.txt", import.meta.url), "utf8");',
        "console.log(JSON.stringify([own, note]));",
        ""
      ].join("\n")
    }
  });
  await buildFixture({ root });
  rmSync(path.join(root, "data"), { recursive: true });
  const { stdout, stderr } = spawnSync(process.execPath, [path.join(root, "out/servers/lint.cjs")], {
    encoding: "utf8"
  });
  assert.equal(stdout.trim(), JSON.stringify([true, NOTE]), stderr);
});

test("a web worker and a preview resolve an asset by import.meta.url, and refuse a path of it", async context => {
  const script = [
    POLYFILLED,
    'log.push(own, import.meta.url, new URL("../data/note.txt", import.meta.url).protocol);',
    // Vite adds a module of its own for this, which asks for `import.meta.resolve`
    'void import("../lib/polyfill.ts");',
    ""
  ].join("\n");
  const root = extensionFixture({
    context,
    manifest: {
      main: undefined,
      sideEffects: false,
      contributes: {
        "markdown.previewScripts": ["./out/preview/math.js"]
      }
    },
    files: {
      ...FILES,
      "entrypoints/main.ts": 'export default { kind: "extension", activate() {} };\n',
      "entrypoints/lint.worker.ts": script,
      "entrypoints/math.preview.ts": script
    }
  });
  await buildFixture({ root });
  const href = "https://file.example/script.js";
  for (const [file, global] of [
    ["out/workers/lint.cjs", "location"],
    ["out/preview/math.js", "document"]
  ] as const) {
    const log: unknown[] = [];
    runInNewContext(readFileSync(path.join(root, file), "utf8"), {
      [global]: {
        href,
        baseURI: href
      },
      URL,
      log
    });
    assert.deepEqual(log, [true, href, "data:"], file);
  }

  const refused = extensionFixture({
    context,
    manifest: {
      main: undefined,
      browser: undefined
    },
    files: {
      "entrypoints/math.preview.ts": "console.log(import.meta.dirname);\n"
    }
  });
  await assert.rejects(
    buildFixture({ root: refused }),
    /entrypoints\/math\.preview\.ts reads import\.meta\.dirname, which only Node has/u
  );
});
