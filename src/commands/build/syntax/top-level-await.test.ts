import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { SourceMap } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { createContext, runInContext } from "node:vm";

import * as z from "zod";

import { TYPESCRIPT_PLUGIN_KIND } from "#entrypoint/kinds.ts";
import { activateInNode, activateInWeb, buildFixture, extensionFixture } from "#testing/build/built-extension.ts";

const SHARED = [
  "export const log: string[] = [];",
  'export const shared = await Promise.resolve("shared");',
  'await using held = { async [Symbol.asyncDispose]() { log.push("disposed"); } };',
  "for await (const part of [1, 2]) { log.push(String(part)); }",
  ""
].join("\n");
const FAILING = "thrown here";

test("both host bundles and the declarations wait for a module's top-level awaits", async context => {
  const root = extensionFixture({
    context,
    manifest: {
      capabilities: {
        virtualWorkspaces: true
      }
    },
    files: {
      "vite.host.config.ts": "export default { build: { minify: false, sourcemap: true } };\n",
      "lib/shared.ts": SHARED,
      "entrypoints/main.ts": [
        'import { log, shared } from "../lib/shared.ts";',
        "export default {",
        '  kind: "extension",',
        "  activate() {",
        '    class KeptName { static label = "kept"; }',
        "    return [shared, ...log, KeptName.name];",
        "  }",
        "};",
        ""
      ].join("\n"),
      "entrypoints/show.ts": [
        'import { shared } from "../lib/shared.ts";',
        "const title = await Promise.resolve(`Show ${shared}`);",
        "export default {",
        '  kind: "command",',
        '  command: "fixture.show",',
        "  title,",
        "  execute() {",
        `    throw new Error("${FAILING}");`,
        "  }",
        "};",
        ""
      ].join("\n")
    }
  });
  const printed = context.mock.method(console, "error");
  const { warnings } = await buildFixture({
    root,
    config: {
      vite: {
        host: "vite.host.config.ts"
      }
    }
  });
  assert.deepEqual(warnings, []);
  assert.deepEqual(
    printed.mock.calls.map(call => call.arguments),
    [],
    "the pass that cannot write the format is no failure"
  );
  const { contributes } = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(contributes.commands[0].title, "Show shared");

  const expected = {
    value: ["shared", "1", "2", "disposed", "KeptName"],
    errors: []
  };
  assert.deepEqual(await activateInNode({ root }), expected);
  assert.deepEqual(await activateInWeb(root), expected);

  for (const file of ["dist/extension.cjs", "dist/web/extension.cjs"]) {
    const lines = readFileSync(path.join(root, file), "utf8").split("\n");
    const line = lines.findIndex(text => text.includes(FAILING));
    const map = new SourceMap(JSON.parse(readFileSync(path.join(root, `${file}.map`), "utf8")));
    const { originalSource, originalLine } = z
      .object({
        originalSource: z.string(),
        originalLine: z.number()
      })
      .parse(map.findEntry(line, lines[line]?.indexOf("throw") ?? 0));
    assert.match(originalSource, /entrypoints\/show\.ts$/u);
    assert.equal(originalLine, 7);
  }
});

const PRINTING =
  'import { shared } from "../lib/shared.ts";\nconst own = await Promise.resolve("own");\nlog(shared, own);\n';

/** What a script given to a webview or a web worker logs, once it has settled. */
async function loggedBy(file: string) {
  const { promise, resolve } = Promise.withResolvers<unknown[]>();
  runInContext(
    readFileSync(file, "utf8"),
    createContext({
      log: (...parts: unknown[]) => resolve(parts)
    })
  );
  return promise;
}

test("servers, workers and previews may await at the top level, in Node and in a browser", async context => {
  const scripts = {
    "lib/shared.ts": SHARED,
    "entrypoints/lint.server.ts": `const log = console.log;\n${PRINTING}`,
    "entrypoints/math.preview.ts": PRINTING,
    "entrypoints/main.ts": 'export default { kind: "extension", activate() {} };\n'
  };
  const inNode = extensionFixture({
    context,
    manifest: {
      browser: undefined,
      contributes: {
        "markdown.previewScripts": ["./out/preview/math.js"]
      }
    },
    files: scripts
  });
  await buildFixture({ root: inNode });
  const { stdout, stderr } = spawnSync(process.execPath, [path.join(inNode, "out/servers/lint.cjs")], {
    encoding: "utf8"
  });
  assert.equal(stdout.trim(), "shared own", stderr);
  assert.deepEqual(await loggedBy(path.join(inNode, "out/preview/math.js")), ["shared", "own"]);

  const inBrowser = extensionFixture({
    context,
    manifest: {
      main: undefined
    },
    files: {
      "lib/shared.ts": SHARED,
      "entrypoints/lint.worker.ts": PRINTING,
      "entrypoints/main.ts": 'export default { kind: "extension", activate() {} };\n'
    }
  });
  await buildFixture({ root: inBrowser });
  assert.deepEqual(await loggedBy(path.join(inBrowser, "out/workers/lint.cjs")), ["shared", "own"]);
});

test("a TypeScript server plugin cannot wait, and the build says where to await instead", async context => {
  const root = extensionFixture({
    context,
    manifest: {
      main: undefined,
      browser: undefined
    },
    files: {
      "lib/shared.ts": SHARED,
      "entrypoints/hints.tsplugin.ts": [
        'import { shared } from "../lib/shared.ts";',
        `export default { kind: "${TYPESCRIPT_PLUGIN_KIND}", create: () => shared };`,
        ""
      ].join("\n")
    }
  });
  await assert.rejects(buildFixture({ root }), /hints\.tsplugin\.ts: tsserver takes a plugin.*`create`/u);
});
