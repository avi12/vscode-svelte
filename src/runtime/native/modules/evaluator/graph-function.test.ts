import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

import { createModuleGraph } from "#runtime/native/modules/module-graph.ts";

import { ModuleFormat } from "./function-evaluator.ts";

const FILE = path.join(tmpdir(), "vscode-hot-function", "m.ts");
const MODULE_ID = FILE.replaceAll("\\", "/");
const EDITS = 200;
const COLLECTIONS = 5;

setFlagsFromString("--expose-gc");
const collectGarbage: () => void = runInNewContext("gc");

/** The module's code as the server writes it in the function format, whose edit number is `edit`. */
function codeOf({ edit }: { edit: number }) {
  const data = JSON.stringify(Array.from({ length: 2000 }, (_, index) => `item${index}-${edit}`));
  return `const data = ${data};\n__vite_ssr_exportName__("edit", () => ${edit});\n__vite_ssr_exportName__("size", () => data.length);\n`;
}

function createFixture({
  context,
  code = codeOf
}: {
  context: TestContext;
  code?: (request: { edit: number; id: string }) => string;
}) {
  let edit = 0;
  const graph = createModuleGraph({
    fetchCode: async id =>
      code({
        edit,
        id
      }),
    staticOf: () => [],
    dynamicOf: () => [],
    fileOf: id => path.normalize(id),
    api: {},
    preamble: "const origin=1;",
    token: "function-test",
    format: ModuleFormat.FUNCTION
  });
  context.after(() => graph.close());
  return {
    /** Edits the module and swaps it in, answering what runs the new version. */
    async swap(next: number) {
      edit = next;
      const module = graph.evaluatedModules.getModuleById(MODULE_ID);
      if (module) {
        graph.evaluatedModules.invalidateModule(module);
      }

      const exported: Record<string, unknown> = Object(await graph.load(MODULE_ID));
      return exported;
    }
  };
}

async function collect() {
  for (let round = 0; round < COLLECTIONS; round++) {
    collectGarbage();

    await new Promise(resolve => setImmediate(resolve));
  }
}

test("the graph runs each edit as a function, and the next edit runs the new code", async context => {
  const { swap } = createFixture({ context });
  assert.equal((await swap(1))["edit"], 1);
  assert.equal((await swap(2))["edit"], 2);
});

test("two hundred edits through the graph keep a handful of versions, not two hundred", async context => {
  const { swap } = createFixture({ context });
  const held: WeakRef<object>[] = [];
  for (let edit = 1; edit <= EDITS; edit++) {
    held.push(new WeakRef(await swap(edit)));
  }

  await collect();
  const kept = held.filter(version => version.deref() !== undefined).length;
  assert.ok(kept <= 2, `${kept} of ${EDITS} versions still held`);
});

test("a function-format module's frames name the source file and its lines", async context => {
  const { swap } = createFixture({
    context,
    code: () => `__vite_ssr_exportName__("fail", () => fail);
function fail() {
  throw new Error("broken");
}
`
  });
  const exported = await swap(1);
  const fail = exported["fail"];
  assert.ok(fail instanceof Function);
  const error: unknown = (() => {
    try {
      return fail();
    } catch (caught) {
      return caught;
    }
  })();
  assert.ok(error instanceof Error);
  assert.ok(String(error.stack).includes(`${FILE}:3:`), String(error.stack));
  assert.ok(!String(error.stack).includes("?vscode-hot="), String(error.stack));
});

test("a module that is never edited, and re-exports, does not keep the versions that imported it", async context => {
  const reexporter = path.join(tmpdir(), "vscode-hot-function", "reexporter.ts").replaceAll("\\", "/");
  const dependency = path.join(tmpdir(), "vscode-hot-function", "dependency.ts").replaceAll("\\", "/");
  const { swap } = createFixture({
    context,
    code({ edit, id }) {
      if (id === dependency) {
        return `__vite_ssr_exportName__("fixed", () => 1);
`;
      }

      if (id === reexporter) {
        return `__vite_ssr_exportAll__(await __vite_ssr_import__(${JSON.stringify(dependency)}));
const later = () => __vite_ssr_dynamic_import__(${JSON.stringify(dependency)});
__vite_ssr_exportName__("later", () => later);
`;
      }

      return `${codeOf({ edit })}const reexported = await __vite_ssr_import__(${JSON.stringify(reexporter)});
__vite_ssr_exportName__("reexported", () => reexported);
`;
    }
  });
  const held: WeakRef<object>[] = [];
  for (let edit = 1; edit <= EDITS; edit++) {
    held.push(new WeakRef(await swap(edit)));
  }

  await collect();
  const kept = held.filter(version => version.deref() !== undefined).length;
  assert.ok(kept <= 2, `${kept} of ${EDITS} versions still held`);
});
