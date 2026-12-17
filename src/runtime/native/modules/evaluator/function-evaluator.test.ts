import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";

import {
  FUNCTION_EPILOGUE,
  FUNCTION_PROLOGUE,
  functionEvaluator,
  MODULE_FORMAT_ENV,
  ModuleFormat,
  moduleFormatOfEnvironment
} from "./function-evaluator.ts";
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
  return harnessReporting({ fixtures });
}

function harnessReporting({ fixtures, onMigrated }: { fixtures: Fixtures; onMigrated?: (report: unknown) => void }) {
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
    external: async ({ specifier }) => ({ specifier }),
    onMigrated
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

test("a package or builtin imports natively, from the version's own file", async () => {
  const { evaluator } = harness({
    "/m.ts": `
const path = await __vite_ssr_import__("node:path");
__vite_ssr_exportName__("sep", () => path.sep);`
  });
  const withDefault = functionEvaluator({
    isProject: specifier => specifier.startsWith("/"),
    versionOf: async id => ({
      id,
      url: `file://${id}?v=1`,
      file: id
    }),
    takeSource: () =>
      FUNCTION_PROLOGUE +
      'const path = await __vite_ssr_import__("node:path");__vite_ssr_exportName__("sep", () => path.sep);' +
      FUNCTION_EPILOGUE
  });
  assert.ok(
    ["/", "\\"].includes(
      String(
        member({
          exported: await withDefault.importModule("/m.ts"),
          name: "sep"
        })
      )
    )
  );
  assert.notEqual(evaluator, undefined);
});

// The output of hot-core's function format (its tests/fixtures/function-format), as the server writes it: the exports
// come first, as getters, before the imports and the code
test("hot-core's own output runs: hoisted exports, a cycle through a function, and dynamic import", async () => {
  const { evaluator } = harness({
    "/project/a.js": `__vite_ssr_exportName__("early", () => early);__vite_ssr_exportName__("late", () => late);const __vite_ssr_import_0__ = await __vite_ssr_import__("/project/b.js", {"importedNames":["other"]});
function early() { return (0,__vite_ssr_import_0__.other)(); }
const late = early;`,
    "/project/b.js": `__vite_ssr_exportName__("other", () => other);const __vite_ssr_import_0__ = await __vite_ssr_import__("/project/a.js", {"importedNames":["late"]});
function other() { return typeof __vite_ssr_import_0__.late; }`,
    "/project/m.js": `__vite_ssr_exportName__("url", () => url);__vite_ssr_exportName__("later", () => later);const url = __vite_ssr_import_meta__.url;
__vite_ssr_import_meta__.hot?.accept();
const later = await __vite_ssr_dynamic_import__("/project/a.js");`
  });
  const entry = await evaluator.importModule("/project/a.js");
  // b ran while a was still before its `late`: through the cycle, `late` is a function declared above its use
  assert.equal(
    callMember({
      exported: entry,
      name: "early"
    }),
    "function"
  );
  const meta = await evaluator.importModule("/project/m.js");
  assert.equal(
    member({
      exported: meta,
      name: "url"
    }),
    "file:///project/m.js?v=3"
  );
  assert.ok(
    member({
      exported: meta,
      name: "later"
    })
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
  takeSource: url => { const source = sources.get(url); sources.delete(url); return source; }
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

test("the environment picks native modules only when it says so", () => {
  assert.equal(moduleFormatOfEnvironment({}), ModuleFormat.FUNCTION);
  assert.equal(moduleFormatOfEnvironment({ [MODULE_FORMAT_ENV]: "function" }), ModuleFormat.FUNCTION);
  assert.equal(moduleFormatOfEnvironment({ [MODULE_FORMAT_ENV]: "native" }), ModuleFormat.NATIVE);
});

test("a module's own call of a forwarded function reaches the newest version, even from an older closure", async () => {
  const fixtures: Record<string, string> = {};
  function source(answer: string) {
    return `
function answer() { return "${answer}"; }
answer = __vite_ssr_forward__("answer", answer);
function run() { return answer(); }
__vite_ssr_exportName__("run", () => run);`;
  }
  fixtures["/a.ts"] = source("v1");
  const { evaluator, edit } = harness(fixtures);
  const first = await evaluator.importModule("/a.ts");
  assert.equal(
    callMember({
      exported: first,
      name: "run"
    }),
    "v1"
  );
  fixtures["/a.ts"] = source("v2");
  edit("/a.ts");
  await evaluator.importModule("/a.ts");
  // While the swap is on, the old generation is still stopped by the code it ran
  assert.equal(
    callMember({
      exported: first,
      name: "run"
    }),
    "v1"
  );
  evaluator.settle({ isApplied: true });
  // The version that was running when the swap landed
  assert.equal(
    callMember({
      exported: first,
      name: "run"
    }),
    "v2"
  );
});

test("a live instance of a class moves to its new version and gets the fields the new one has", async () => {
  const fixtures: Record<string, string> = {};
  /** The code hot-core writes for a class of this shape. */
  function source({ label, hasExtra }: { label: string; hasExtra: boolean }) {
    return `
class Panel {[Symbol.for("vscode-svelte.instance")]=typeof __vite_ssr_track__==="function"?__vite_ssr_track__(this,"Panel",false):undefined;static [Symbol.for("vscode-svelte.fields")](o){if(!("title" in o)){o["title"]=(function(){return ("t");}).call(o);}${hasExtra ? 'if(!("badge" in o)){o["badge"]=(function(){return ("b");}).call(o);}' : ""}}
  title = "t";
  ${hasExtra ? 'badge = "b";' : ""}
  describe() { return "${label}:" + this.title + ":" + (this.badge ?? "none"); }
};typeof __vite_ssr_class__==="function"&&__vite_ssr_class__("Panel", Panel);
__vite_ssr_exportName__("make", () => () => new Panel());`;
  }
  fixtures["/panel.ts"] = source({
    label: "v1",
    hasExtra: false
  });
  const reports: unknown[] = [];
  const { evaluator, edit } = harnessReporting({
    fixtures,
    onMigrated: report => reports.push(report)
  });
  const first = await evaluator.importModule("/panel.ts");
  const make = member({
    exported: first,
    name: "make"
  });
  assert.ok(make instanceof Function);
  const live: { describe(): string } = make();
  assert.equal(live.describe(), "v1:t:none");
  fixtures["/panel.ts"] = source({
    label: "v2",
    hasExtra: true
  });
  edit("/panel.ts");
  await evaluator.importModule("/panel.ts");
  // The instance built by the old code now runs the new class and has its new field
  assert.equal(live.describe(), "v2:t:b");
  assert.equal(reports.length, 1);
});
