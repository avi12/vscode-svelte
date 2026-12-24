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

/** Runs the modules of `code`, by id, from the first one. */
async function runModules(code: Record<string, string>) {
  const runner = createWebRunner({
    fetchModule: async id => code[id] ?? "",
    fetchDependency: () => Promise.reject(new Error("no dependencies here")),
    resolveComputed: async () => undefined,
    api: {},
    preamble: "",
    fetch: globalThis.fetch
  });
  const [entry = ""] = Object.keys(code);
  const made: { result?: unknown } = Object(await runner.import(entry));
  return made.result;
}

function importing({ id, name }: { id: string; name: string }) {
  return `const found = await __vite_ssr_import__(${JSON.stringify(id)}, { importedNames: [${JSON.stringify(name)}] });`;
}

const ONE = '__vite_ssr_exportName__("one", () => 1);';

test("an import of a name that the module does not export fails", async () => {
  function entry(name: string) {
    return `${importing({
      id: "/e/a.ts",
      name
    })}__vite_ssr_exportName__("result", () => found.${name});`;
  }

  assert.equal(
    await runModules({
      "/e/entry.ts": entry("one"),
      "/e/a.ts": ONE
    }),
    1
  );
  await assert.rejects(
    runModules({
      "/e/entry.ts": entry("missing"),
      "/e/a.ts": ONE
    }),
    {
      name: "SyntaxError",
      message: /entry\.ts imports "missing" of \/e\/a\.ts, which does not export it/u
    }
  );
  await assert.rejects(
    runModules({
      "/e/entry.ts": entry("one"),
      "/e/a.ts":
        '__vite_ssr_exportAll__(await __vite_ssr_import__("/e/b.ts"));' +
        '__vite_ssr_exportAll__(await __vite_ssr_import__("/e/c.ts"));',
      "/e/b.ts": ONE,
      "/e/c.ts": '__vite_ssr_exportName__("one", () => 2);'
    }),
    { message: /two "export \*" give a different one/u }
  );
});

test("a module of an import cycle may name what the other has yet to export", async () => {
  const result = await runModules({
    "/e/entry.ts": `__vite_ssr_exportName__("result", () => found.read());${importing({
      id: "/e/a.ts",
      name: "read"
    })}__vite_ssr_exportName__("late", () => "late");`,
    "/e/a.ts": `__vite_ssr_exportName__("read", () => () => found.late);${importing({
      id: "/e/entry.ts",
      name: "late"
    })}`
  });
  assert.equal(result, "late");
});
