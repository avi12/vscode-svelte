import assert from "node:assert/strict";
import { test } from "node:test";

import { createWebRunner } from "#runtime/web/runner.ts";

const IMPORTER = "/extension/lib/entry.ts";
const WORDS = "/extension/lib/words/en.ts";

/** Runs a module of `code` beside one of words, and answers its `result` and what the bridge was asked. */
async function run(code: string) {
  const asked: string[] = [];
  const runner = createWebRunner({
    fetchModule: async id =>
      id === IMPORTER ? code : `__vite_ssr_exportName__("word", () => ${JSON.stringify(id.replace(WORDS, "one"))});`,
    fetchDependency: () => Promise.reject(new Error("no dependencies here")),
    async resolveComputed({ specifier, importer }) {
      asked.push(`${importer} ${specifier}`);
      const id = specifier.replace("./words/en.ts", WORDS);
      return id === specifier ? undefined : id;
    },
    api: {},
    preamble: "",
    fetch: globalThis.fetch
  });
  const made: { result?: unknown } = Object(await runner.import(IMPORTER));
  return {
    result: made.result,
    asked
  };
}

function exporting(result: string) {
  return `const language = "en"; const result = ${result}; __vite_ssr_exportName__("result", () => result);`;
}

test("a module's namespace is a module object", async () => {
  const { result } = await run(
    exporting(`Object.prototype.toString.call(await __vite_ssr_import__(${JSON.stringify(WORDS)}))`)
  );
  assert.equal(result, "[object Module]");
});

test("a computed import() asks the bridge which module it names", async () => {
  const { result, asked } = await run(exporting("(await __vite_ssr_dynamic_import__(`./words/${language}.ts`)).word"));
  assert.equal(result, "one");
  assert.deepEqual(asked, [`${IMPORTER} ./words/en.ts`]);
});

test("a computed import() of a text asks for the file's text", async () => {
  const { result } = await run(
    exporting("(await __vite_ssr_dynamic_import__(`./words/${language}.ts`, { with: { type: 'text' } })).word")
  );
  assert.equal(result, "one?text");
});

test("an import() that names nothing the host has rejects and says so", async () => {
  await assert.rejects(run(exporting("await __vite_ssr_dynamic_import__(`node:${'fs'}`)")), {
    message: /entry\.ts imports node:fs, which the web extension host \(a web worker\) does not have/u
  });
  await assert.rejects(run(exporting("await __vite_ssr_dynamic_import__('./a', { with: { type: 'bytes' } })")), {
    name: "TypeError",
    message: /entry\.ts imports "\.\/a" with \{ type: "bytes" \}, which is no type of import: use "text" or "json"/u
  });
});
