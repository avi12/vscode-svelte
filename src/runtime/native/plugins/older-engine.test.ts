import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { SourceMap } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";

import * as vite from "vite";

import { openContainer } from "./compile-parts/container.ts";
import { createPluginCompiler } from "./compiler.ts";
import { lacksSyntax, olderEnginePlugins } from "./older-engine.ts";

const PACKAGE_FOLDER = fileURLToPath(new URL("../../../..", import.meta.url));
/** The V8 of Node 22.19, which VS Code 1.105 runs a remote window's extension host on. */
const REMOTE_V8 = "12.4.254.21-node.29";
const DESKTOP_V8 = "13.8.258.32-electron.0";
const USING = "function read() {\n  using file = open();\n  return file.name;\n}\nexport { read };\n";

async function folder(context: TestContext) {
  const root = (await realpath(await mkdtemp(path.join(tmpdir(), "older-engine-")))).replaceAll("\\", "/");
  context.after(() =>
    rm(root, {
      recursive: true,
      force: true
    })
  );
  return root;
}

test("tells the V8 of a remote window before VS Code 1.123 from the ones that read everything", () => {
  assert.ok(lacksSyntax(REMOTE_V8));
  assert.ok(!lacksSyntax("13.6.233.17-node.37"));
  assert.ok(!lacksSyntax(DESKTOP_V8));
  assert.ok(!lacksSyntax("14.0.1"));
});

test("compiles `using` for the V8 that refuses it, with its helper as a file, and for no other", async context => {
  const root = await folder(context);
  async function compiled({ v8Version, name, source }: { v8Version: string; name: string; source: string }) {
    const compiler = await createPluginCompiler({
      root,
      packageFolder: PACKAGE_FOLDER,
      configFile: "",
      stubFolder: root,
      v8Version
    });
    context.after(compiler.close);
    const { code, error } = await compiler.compile({
      id: `${root}/${name}`,
      source
    });
    assert.equal(error, undefined);
    return code ?? "";
  }

  for (const name of ["main.ts", "main.js"]) {
    const older = await compiled({
      v8Version: REMOTE_V8,
      name,
      source: USING
    });
    assert.doesNotMatch(older, /\busing file\b/u);
    // The server has no package of Vite's own
    assert.match(older, /from "[^"]+\.vite-virtual"/u);
    assert.match(older, /sourceMappingURL/u);
  }
  assert.match(
    await compiled({
      v8Version: DESKTOP_V8,
      name: "main.ts",
      source: USING
    }),
    /\busing file = open\(\)/u
  );
  // What holds nothing newer stays as it is
  const plain = "export const note = 'a file';";
  assert.equal(
    await compiled({
      v8Version: REMOTE_V8,
      name: "note.js",
      source: plain
    }),
    plain
  );
});

test("a pattern the V8 refuses is made where it is used, and the map still names the column after it", async context => {
  const root = await folder(context);
  await writeFile(`${root}/package.json`, "{}");
  const plugins = await olderEnginePlugins({
    vite,
    viteFolder: PACKAGE_FOLDER,
    v8Version: REMOTE_V8,
    canRead: ({ pattern }) => !pattern.startsWith("(?i:")
  });
  const environment = await openContainer({
    vite,
    config: {
      root,
      configFile: false,
      logLevel: "silent",
      plugins
    },
    names: new Set(plugins.map(({ name }) => name)),
    name: "ssr"
  });
  context.after(() => environment.close());
  const source = String.raw`const has = /(?i:"a)/g.test("A"), other = /(?:b)/u, failed = missing();`;
  const { code, map } = await environment.pluginContainer.transform(source, `${root}/main.js`);
  assert.ok(
    code.startsWith(String.raw`const has = (new globalThis.RegExp("(?i:\"a)", "g")).test("A"), other = /(?:b)/u,`),
    code
  );
  assert.ok(map && "mappings" in map);
  const entry = new SourceMap(JSON.parse(JSON.stringify(map))).findEntry(0, code.indexOf("missing"));
  assert.equal(Object(entry).originalColumn, source.indexOf("missing"));
});
