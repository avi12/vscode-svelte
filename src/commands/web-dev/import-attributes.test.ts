import assert from "node:assert/strict";
import { test } from "node:test";

import { moduleRunnerTransform } from "vite";

import { createWebRunner } from "#runtime/web/runner.ts";

import { keepAttributes } from "./import-attributes.ts";

const ENTRY = "/extension/entry.js";
/** What the server answers for each file, as a module. */
const MODULES: Readonly<Record<string, string>> = {
  "/extension/data.json": "export default { a: 1 };\nexport const a = 1;\n",
  "/extension/list.data?text": 'export default "[1, 2]";\n'
};

/** What the entry exports as `result`, run as `dev --web` runs it. */
async function run(source: string) {
  const runner = createWebRunner({
    async fetchModule(id) {
      const code = keepAttributes(id === ENTRY ? source : (MODULES[id] ?? "throw new Error('not served')"));
      const transformed = await moduleRunnerTransform(code, null, id, code);
      return transformed?.code ?? "";
    },
    fetchDependency: () => Promise.reject(new Error("no dependencies here")),
    resolveComputed: async () => undefined,
    api: {},
    preamble: "",
    fetch: globalThis.fetch
  });
  const { result }: { result?: unknown } = Object(await runner.import(ENTRY));
  return result;
}

test("an import with { type: 'json' } gives the value of a file of any name, as the default export alone", async () => {
  const result = await run(
    [
      'import * as data from "/extension/data.json" with { type: "json" };',
      'import { a } from "/extension/data.json";',
      'import list from "/extension/list.data" with { "type": "json" };',
      'const { default: again } = await import("/extension/" + "list.data", { with: { type: "json" } });',
      "export const result = [Object.keys(data), data.default.a, a, list, again];"
    ].join("\n")
  );
  assert.deepEqual(result, [["default"], 1, 1, [1, 2], [1, 2]]);
});

test("a declaration of a type that no host has fails, naming both modules", async () => {
  await assert.rejects(run('export * from "/extension/data.json" with { type: "bytes" };'), {
    name: "TypeError",
    message:
      '/extension/entry.js imports "/extension/data.json" with { type: "bytes" }, which is no type of import: ' +
      'use "text" or "json", or leave the attribute out'
  });
  await assert.rejects(run('import { b } from "/extension/data.json" with { type: "json" };'), {
    name: "SyntaxError",
    message: /imports "b" of \/extension\/data\.json, which does not export it/u
  });
});

test("the attributes move no line", () => {
  const source = 'import a from "./a" with {\n  type: "json"\n};\nwith_(a);\n';
  const kept = keepAttributes(source);
  assert.equal(kept.split("\n").indexOf("with_(a);"), 3);
  assert.equal(keepAttributes("const width = 1;"), "const width = 1;");
});
