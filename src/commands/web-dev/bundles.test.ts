// What a host module of a web extension host gets from a dependency: bundled here, run by the web runner
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { bundleDependency } from "#commands/web-dev/bundles.ts";
import { createWebRunner } from "#runtime/web/runner.ts";
import { importHostVite } from "#shared/vite/own-vite.ts";

const root = mkdtempSync(path.join(tmpdir(), "vscode-svelte-bundles-"));
after(() =>
  rmSync(root, {
    recursive: true,
    force: true
  })
);
const vite = await importHostVite();
const api = { version: "1.105.0" };
const HOST_MODULE = "/extension/entry.ts";

function write(files: Record<string, string>) {
  for (const [file, content] of Object.entries({
    "package.json": JSON.stringify({
      name: "fixture",
      engines: {
        vscode: "^1.105.0"
      }
    }),
    ...files
  })) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
}

/** Runs `use`, the body of a host module that imports `file` as `dependency`, and answers its `result`. */
async function used({ file, use }: { file: string; use: string }) {
  const { href } = pathToFileURL(path.join(root, file));
  const runner = createWebRunner({
    fetchModule: async () =>
      `const dependency = await __vite_ssr_import__("external:${href}"); const result = (${use})();` +
      '__vite_ssr_exportName__("result", () => result);',
    fetchDependency: url =>
      bundleDependency({
        vite,
        root,
        file: fileURLToPath(url)
      }),
    resolveComputed: async () => undefined,
    api,
    preamble: "",
    fetch: globalThis.fetch
  });
  const made: { result?: unknown } = Object(await runner.import(HOST_MODULE));
  return made.result;
}

test("an ES module dependency keeps its live exports, its namespace and strict mode", async () => {
  write({
    "live.mjs": [
      "#!/usr/bin/env node",
      'import * as vscode from "vscode";',
      "export let count = 0;",
      "export function bump() { count++; }",
      "export const self = (function () { return typeof this; })();",
      "export const { version } = vscode;"
    ].join("\n")
  });
  const result = await used({
    file: "live.mjs",
    use: `() => {
      dependency.bump();
      const { count, self, version } = dependency;
      return { count, self, version, names: Object.keys(dependency).toSorted(), tag: String(dependency) };
    }`.replace("String(dependency)", "Object.prototype.toString.call(dependency)")
  });
  assert.deepEqual(result, {
    count: 1,
    self: "undefined",
    version: api.version,
    names: ["bump", "count", "self", "version"],
    tag: "[object Module]"
  });
});

test("an ES module dependency may await at its top level and import by attribute", async () => {
  write({
    "note.txt": "\uFEFFtext",
    "data.json": '{"a":1,"__proto__":{"polluted":true}}',
    "latest.mjs": [
      'import text from "./note.txt" with { type: "text" };',
      'import data from "./data.json" with { type: "json" };',
      "export const late = await Promise.resolve(text);",
      "export const own = [Object.hasOwn(data, '__proto__'), data.polluted];",
      "const log = [];",
      '{ using one = { [Symbol.dispose]() { log.push("disposed"); } }; }',
      "export { log };"
    ].join("\n")
  });
  const result = await used({
    file: "latest.mjs",
    use: "() => ({ late: dependency.late, own: dependency.own, log: dependency.log })"
  });
  assert.deepEqual(result, {
    late: "text",
    own: [true, undefined],
    log: ["disposed"]
  });
});

test("a CommonJS dependency answers its exports as the default too, whatever marks they carry", async () => {
  write({
    "node_modules/marked/index.js": [
      'Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });',
      'const vscode = require("vscode");',
      "implicit = vscode.version;",
      "exports.version = implicit;"
    ].join("\n"),
    "assigned.cjs": "module.exports = () => 1; module.exports.extra = 2;",
    "interop.cjs": "exports.__esModule = true; exports.default = 1; exports.named = 2;"
  });
  const marked = await used({
    file: "node_modules/marked/index.js",
    use: "() => [dependency.version, dependency.default.version]"
  });
  assert.deepEqual(marked, [api.version, api.version]);
  const assigned = await used({
    file: "assigned.cjs",
    use: "() => [dependency.default(), dependency.extra]"
  });
  assert.deepEqual(assigned, [1, 2]);
  const interop = await used({
    file: "interop.cjs",
    use: "() => [dependency.default, dependency.named]"
  });
  assert.deepEqual(interop, [1, 2]);
});

test("a dependency has the large globals that the engine lacks", async context => {
  const own = Object.getOwnPropertyDescriptor(globalThis, "Temporal");
  delete Object(globalThis).Temporal;
  context.after(() => own && Object.defineProperty(globalThis, "Temporal", own));
  const day = '() => Temporal.PlainDate.from("2026-01-31").add({ months: 1 }).toString()';
  write({
    "dates.mjs": `export const day = ${day};`,
    "dates.cjs": `exports.day = ${day};`
  });
  for (const file of ["dates.mjs", "dates.cjs"]) {
    assert.equal(
      await used({
        file,
        use: "() => dependency.day()"
      }),
      "2026-02-28"
    );
  }

  assert.ok(!("Temporal" in globalThis));
});
