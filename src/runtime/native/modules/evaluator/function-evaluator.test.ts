import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";

import { FUNCTION_EPILOGUE, FUNCTION_PROLOGUE, functionEvaluator } from "./function-evaluator.ts";
import type { FunctionVersion } from "./function-evaluator.ts";

const SELF = new URL("./function-evaluator.ts", import.meta.url).href;

/** What a module exports under `name`. */
function member({ exported, name }: { exported: Record<string, unknown>; name: string }) {
  return exported[name];
}

/** Calls the function a module exports under `name`. */
function callMember({ exported, name }: { exported: Record<string, unknown>; name: string }) {
  const found = member({
    exported,
    name
  });
  assert.ok(found instanceof Function, `${name} is not a function`);
  return found();
}

/** Modules as Vite's ssrTransform writes them, by id. */
type Fixtures = Record<string, string>;

function harness(fixtures: Fixtures) {
  const versions = new Map<string, FunctionVersion>();
  const sources = new Map<string, string>();
  let count = 0;
  const evaluator = functionEvaluator({
    isProject: specifier => specifier.startsWith("/"),
    async versionOf(id) {
      const known = versions.get(id);
      if (known !== undefined) {
        return known;
      }

      const code = fixtures[id];
      assert.notEqual(code, undefined, `no fixture for ${id}`);
      count++;
      const version = {
        id,
        url: `file://${id}?v=${count}`,
        file: id
      };
      versions.set(id, version);
      sources.set(version.url, FUNCTION_PROLOGUE + code + FUNCTION_EPILOGUE);
      return version;
    },
    takeSource(url) {
      const source = sources.get(url);
      sources.delete(url);
      return source;
    },
    external: async specifier => ({ specifier })
  });
  return {
    evaluator,
    /** The next import of the module runs the code now in `fixtures`. */
    edit: (id: string) => versions.delete(id)
  };
}

test("an import cycle keeps live bindings: what a module exports changes for the one that imported it", async () => {
  const { evaluator } = harness({
    "/a.ts": `
const __vite_ssr_import_0__ = await __vite_ssr_import__("/b.ts");
let count = 1;
function bump() { count++; }
__vite_ssr_exportName__("count", () => count);
__vite_ssr_exportName__("bump", () => bump);
__vite_ssr_exportName__("read", () => __vite_ssr_import_0__.read);`,
    "/b.ts": `
const __vite_ssr_import_0__ = await __vite_ssr_import__("/a.ts");
function read() { return __vite_ssr_import_0__.count; }
__vite_ssr_exportName__("read", () => read);`
  });
  const first = await evaluator.importModule("/a.ts");
  assert.equal(
    callMember({
      exported: first,
      name: "read"
    }),
    1
  );
  callMember({
    exported: first,
    name: "bump"
  });
  assert.equal(
    callMember({
      exported: first,
      name: "read"
    }),
    2
  );
});

test("top-level await finishes before the importer runs on", async () => {
  const { evaluator } = harness({
    "/slow.ts": `
const value = await new Promise(resolve => setTimeout(resolve, 10, "late"));
__vite_ssr_exportName__("value", () => value);`,
    "/entry.ts": `
const __vite_ssr_import_0__ = await __vite_ssr_import__("/slow.ts");
__vite_ssr_exportName__("seen", () => __vite_ssr_import_0__.value);`
  });
  const entry = await evaluator.importModule("/entry.ts");
  assert.equal(
    member({
      exported: entry,
      name: "seen"
    }),
    "late"
  );
});

test("a throwing module rejects its importer and its stack names the version's URL", async () => {
  const { evaluator } = harness({
    "/bad.ts": `
const first = 1;
throw new Error("broken " + first);`
  });
  const error: unknown = await evaluator.importModule("/bad.ts").catch((caught: unknown) => caught);
  assert.ok(error instanceof Error);
  // Line 1 holds the prologue with the fixture's first (empty) line, so the throw is on line 3 of the source text
  assert.match(String(error.stack), /file:\/\/\/bad\.ts\?v=1:3:/u);
});

test("import.meta carries the version's url, filename, dirname and hot", async () => {
  const { evaluator } = harness({
    "/dir/m.ts": `
__vite_ssr_exportName__("meta", () => __vite_ssr_import_meta__);`
  });
  const exported = await evaluator.importModule("/dir/m.ts");
  const meta = member({
    exported,
    name: "meta"
  });
  assert.ok(typeof meta === "object" && meta !== null);
  const fields: Record<string, unknown> = { ...meta };
  assert.equal(
    member({
      exported: fields,
      name: "url"
    }),
    "file:///dir/m.ts?v=1"
  );
  assert.equal(
    member({
      exported: fields,
      name: "filename"
    }),
    "/dir/m.ts"
  );
  assert.match(
    String(
      member({
        exported: fields,
        name: "dirname"
      })
    ),
    /dir$/u
  );
});

test("externals and dynamic imports answer through the evaluator's own lookups", async () => {
  const { evaluator } = harness({
    "/m.ts": `
const vscode = await __vite_ssr_import__("vscode");
const later = await __vite_ssr_dynamic_import__("/n.ts");
__vite_ssr_exportName__("vscode", () => vscode);
__vite_ssr_exportName__("later", () => later);`,
    "/n.ts": `__vite_ssr_exportName__("n", () => 2);`
  });
  const exported = await evaluator.importModule("/m.ts");
  assert.deepEqual(
    member({
      exported,
      name: "vscode"
    }),
    { specifier: "vscode" }
  );
  const later = member({
    exported,
    name: "later"
  });
  assert.ok(typeof later === "object" && later !== null);
  assert.equal(
    member({
      exported: {
        ...later
      },
      name: "n"
    }),
    2
  );
});

test("an edited module runs its new code, and importing it again does not rerun the one that did not change", async () => {
  const fixtures: Fixtures = {
    "/m.ts": `__vite_ssr_exportName__("v", () => 1);`
  };
  const { evaluator, edit } = harness(fixtures);
  assert.equal(
    member({
      exported: await evaluator.importModule("/m.ts"),
      name: "v"
    }),
    1
  );
  assert.equal(
    member({
      exported: await evaluator.importModule("/m.ts"),
      name: "v"
    }),
    1
  );
  fixtures["/m.ts"] = `__vite_ssr_exportName__("v", () => 2);`;
  edit("/m.ts");
  assert.equal(
    member({
      exported: await evaluator.importModule("/m.ts"),
      name: "v"
    }),
    2
  );
  assert.deepEqual([...evaluator.evaluatedUrls().values()], ["file:///m.ts?v=2"]);
});

test("two hundred edits keep one version, where native modules would keep two hundred", () => {
  const probe = `
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { functionEvaluator, FUNCTION_PROLOGUE, FUNCTION_EPILOGUE } from ${JSON.stringify(SELF)};
setFlagsFromString("--expose-gc");
const collectGarbage = runInNewContext("gc");
const sources = new Map();
let count = 0;
const versions = new Map();
const evaluator = functionEvaluator({
  isProject: specifier => specifier.startsWith("/"),
  versionOf: async id => {
    if (!versions.has(id)) {
      count++;
      const url = "file://" + id + "?v=" + count;
      versions.set(id, { id, url, file: id });
      const data = JSON.stringify(Array.from({ length: 2000 }, (unused, index) => "item" + index + "-" + count));
      sources.set(url, FUNCTION_PROLOGUE + "const data = " + data + ";__vite_ssr_exportName__('size', () => data.length);" + FUNCTION_EPILOGUE);
    }
    return versions.get(id);
  },
  takeSource: url => { const source = sources.get(url); sources.delete(url); return source; },
  external: async () => ({})
});
const held = [];
for (let edit = 0; edit < 200; edit++) {
  versions.delete("/m.ts");
  const exported = await evaluator.importModule("/m.ts");
  held.push(new WeakRef(exported));
}
for (let round = 0; round < 5; round++) {
  collectGarbage();
  await new Promise(resolve => setImmediate(resolve));
}
process.stdout.write(String(held.filter(ref => ref.deref() !== undefined).length));
`;
  const output = execFileSync(process.execPath, ["--input-type=module", "-e", probe], {
    encoding: "utf8",
    env: {
      ...process.env,
      NODE_OPTIONS: ""
    }
  });
  assert.ok(Number(output) <= 2, `${output} versions still held`);
});
