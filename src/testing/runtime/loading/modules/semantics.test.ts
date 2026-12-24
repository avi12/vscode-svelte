// What the code of a host module means, through the loader and the real server: as in the ES module it is written as
import assert from "node:assert/strict";
import path from "node:path";
import { after, describe, it } from "node:test";

import { EVERY_ANSWER, EVERY_API } from "#testing/es/every-api.ts";

import { setUpProject } from "./project.ts";
import type { Files } from "./project.ts";

const IMPORT_GLOBAL = "hostModulesImport";
const ENTRY = `export default {
  kind: "extension",
  activate() {
    globalThis.${IMPORT_GLOBAL} = (file: string) => import(file);
  }
};
`;
const PACKAGE = {
  "node_modules/dual/package.json": JSON.stringify({
    exports: {
      "./notes.txt": "./notes.txt",
      "./data.json": "./data.json",
      ".": {
        import: "./module.js",
        require: "./common.cjs"
      }
    }
  }),
  "node_modules/dual/notes.txt": "of the package",
  "node_modules/dual/data.json": `{ "of": "the package" }`,
  "node_modules/dual/module.js": "",
  "node_modules/dual/common.cjs": "",
  "node_modules/wrapped/package.json": "{}",
  "node_modules/wrapped/index.js": `(function (root, factory) { module.exports = factory(); })(this, () => ({
  run: () => "wrapped"
}));`,
  "node_modules/named/package.json": JSON.stringify({
    type: "module",
    exports: "./index.js"
  }),
  "node_modules/named/index.js": "export const present = 1;"
};

interface Case {
  title: string;
  /** The module's code, whose `result` is looked at. */
  code: string;
  expected: unknown;
  /** The files beside it, by name. */
  files?: Files;
}
const CASES: Case[] = [
  {
    title: "a function is a constructor, whose prototype is its instances'",
    code: `function Panel(title) { this.title = title; }
Panel.prototype.describe = function () { return "panel " + this.title; };
class Wide extends Panel {}
export const result = [
  new Panel("a").describe(), new Wide("b").describe(), new Wide("b") instanceof Panel,
  new Panel("a").constructor === Panel, Panel.length
];`,
    expected: ["panel a", "panel b", true, true, 1]
  },
  {
    title: "a generator and an async function are what they are",
    code: `function* count() { yield 1; }
async function load(first, second) {}
export const result = [count() instanceof count, [...count()], load.constructor.name, load.length, load.name];`,
    expected: [true, [1], "AsyncFunction", 2, "load"]
  },
  {
    title: "a namespace object has its names in order, and takes no other",
    code: `import * as names from "./names.js";
let isAdded = true;
try { names.other = 1; } catch { isAdded = false; }
export const result = [Object.keys(names), Object.isExtensible(names), isAdded];`,
    files: {
      "names.js": "export const second = 2;\nexport const first = 1;"
    },
    expected: [["first", "second"], false, false]
  },
  {
    title: "a name that two star exports give differently is none, and one they share is one",
    code: `import * as names from "./star.js";
export const result = Object.keys(names);`,
    files: {
      "star.js": `export * from "./one.js";\nexport * from "./other.js";\nexport const own = 1;`,
      "one.js": "export const own = 0;\nexport const clash = 1;\nexport const shared = {};",
      "other.js": `export const clash = 2;\nexport { shared } from "./one.js";`
    },
    expected: ["own", "shared"]
  },
  {
    title: "modules that import each other run, and name what the other one exports only later",
    code: `import { late, viaStar } from "./cycle.js";
export const own = "own";
export const result = [late(), viaStar];`,
    files: {
      "cycle.js": `import { helper } from "./helper.js";\nexport const late = () => helper();\nexport * from "./helper.js";`,
      "helper.js": `import { late } from "./cycle.js";\nexport const helper = () => typeof late;\nexport const viaStar = 1;`
    },
    expected: ["function", 1]
  },
  {
    title: "modules imported side by side wait for their top-level awaits together, so one may wait for the next",
    code: `import { order } from "./order.js";
import { heard } from "./listening.js";
import "./speaking.js";
export const result = [heard, ...order];`,
    files: {
      "order.js": "export const order = [];\nexport const { promise, resolve } = Promise.withResolvers();",
      "listening.js": `import { order, promise } from "./order.js";
order.push("listening");
export const heard = await promise;
order.push("heard");`,
      "speaking.js": `import { order, resolve } from "./order.js";
order.push("speaking");
resolve("word");`
    },
    expected: ["word", "listening", "speaking", "heard"]
  },
  {
    title: "JSON by its attribute is the default export alone, with a __proto__ key as data",
    code: `import * as names from "./data.json" with { type: "json" };
import byName, { count } from "./data.json";
const { default: data } = names;
export const result = [Object.keys(names), Object.keys(data), data.polluted === undefined, byName === data, count];`,
    files: {
      "data.json": `\uFEFF{ "__proto__": { "polluted": true }, "count": 2 }`
    },
    expected: [["default"], ["__proto__", "count"], true, true, 2]
  },
  {
    title: "a file of any extension is JSON or text as its import asks",
    code: `import places from "./places.geojson" with { type: "json" };
import text from "./data.json" with { type: "text" };
export const result = [places.type, text];`,
    files: {
      "places.geojson": `{ "type": "Point" }`,
      "data.json": "{ }"
    },
    expected: ["Point", "{ }"]
  },
  {
    title: "import() with a computed specifier passes its attributes on",
    code: `const name = "data";
const ofPackage = "dual/";
const json = { with: { type: "json" } };
const text = { with: { type: "text" } };
export const result = [
  (await import(\`./\${name}.json\`, json)).default.a,
  (await import(\`./\${name}.txt\`, text)).default,
  (await import(new URL("./data.txt", import.meta.url).href, text)).default,
  (await import(ofPackage + "data.json", json)).default.of,
  (await import(ofPackage + "notes.txt", text)).default
];`,
    files: {
      "data.json": `{ "a": 1 }`,
      "data.txt": "\uFEFFa\u2028b"
    },
    expected: [1, "a\u2028b", "a\u2028b", "the package", "of the package"]
  },
  {
    title: "import() with a computed specifier gives the module that a static import gives",
    code: `import { state } from "./state.js";
const name = "./state.js";
export const result = (await import(name)).state === state;`,
    files: {
      "state.js": "export const state = {};"
    },
    expected: true
  },
  {
    title: "import() works in eval and in new Function",
    code: `const inEval = await eval("import('node:path')");
const inFunction = await new Function("return import('node:path')")();
export const result = [typeof inEval.join, typeof inFunction.join];`,
    expected: ["function", "function"]
  },
  {
    title: "import.meta.resolve finds what an import finds",
    code: `const urlOf = specifier => import.meta.resolve(specifier).split("/").at(-1);
export const result = [urlOf("./other.js"), urlOf("dual"), import.meta.resolve("fs"), import.meta.resolve("https://a.b/c")];`,
    expected: ["other.js", "module.js", "node:fs", "https://a.b/c"]
  },
  {
    title: "a CommonJS file exports its members, and `module.exports` as the default",
    code: `import legacy, { count } from "./legacy.cjs";
import text from "./legacy.cjs" with { type: "text" };
const name = "./legacy.cjs";
export const result = [legacy(), count, (await import(name)).default === legacy, (await import(name)).count, text];`,
    files: {
      "legacy.cjs": "module.exports = () => __filename.length > 0; module.exports.count = 1;"
    },
    expected: [true, 1, true, 1, "module.exports = () => __filename.length > 0; module.exports.count = 1;"]
  },
  {
    title: "a name of a CommonJS package that Node cannot find by reading it is a member of its exports",
    code: `import wrapped, { run } from "wrapped";
export const result = [run(), run === wrapped.run];`,
    expected: ["wrapped", true]
  }
];

/** Imports that fail, by what the message names besides the module that has the import. */
const FAILURES = [
  {
    title: "a name the module does not export",
    code: `import { absent } from "./names.js";\nexport const result = absent;`,
    message: /"absent" of \S+\/names\.js, which does not export it/u
  },
  {
    title: "a name that a package does not export",
    code: `import { absent } from "named";\nexport const result = absent;`,
    message: /"absent" of \S+\/named\/index\.js, which does not export it/u
  },
  {
    title: "a name re-exported that the module does not export",
    code: `export { absent as result } from "./names.js";`,
    message: /"absent" of \S+\/names\.js, which does not export it/u
  },
  {
    title: "a name that two star exports give differently",
    code: `import { clash } from "./star.js";\nexport const result = clash;`,
    message: /"clash" of \S+\/star\.js, where two "export \*" give a different one/u
  },
  {
    title: "a type that no host module gets",
    code: `import data from "./data.bin" with { type: "bytes" };\nexport const result = data;`,
    message: /data\.bin" with \{ type: "bytes" \}, which is no type of import: use "text" or "json"/u
  },
  {
    title: "a type that no host module gets, of an import()",
    code: `export const result = await import("./names.js", { with: { type: "css" } });`,
    message: /names\.js" with \{ type: "css" \}, which gives a CSSStyleSheet: only a page has one/u
  }
];
const FAILURE_FILES = {
  "names.js": "export const present = 1;",
  "star.js": `export * from "./one.js";\nexport * from "./other.js";`,
  "one.js": "export const clash = 1;",
  "other.js": "export const clash = 2;",
  "data.bin": "bytes"
};

describe("host modules", () => {
  const globals: Record<string, unknown> = globalThis;
  const { folder: root, write } = setUpProject({
    ...PACKAGE,
    "entrypoints/importer.ts": ENTRY
  });
  let folderCount = 0;

  /** Imports a module among other files in a folder of its own, through the loader. */
  async function load({ name, code, files = {} }: { name: string; code: string; files?: Files }) {
    folderCount += 1;
    const folder = `lib/case-${folderCount}`;
    const written = Object.entries({
      ...files,
      [name]: code
    });
    write(Object.fromEntries(written.map(([file, content]) => [`${folder}/${file}`, content])));
    const run = globals[IMPORT_GLOBAL];
    assert.ok(run instanceof Function);
    const loaded: unknown = await run(path.join(root, folder, name).replaceAll("\\", "/"));
    return Object(loaded).result;
  }

  after(() => {
    delete globals[IMPORT_GLOBAL];
  });

  for (const name of ["main.js", "main.ts"]) {
    for (const { title, code, files = {}, expected } of CASES) {
      it(`${name}: ${title}`, async () => {
        assert.deepEqual(
          await load({
            name,
            code,
            files
          }),
          expected
        );
      });
    }

    for (const { title, code, message } of FAILURES) {
      it(`${name}: an import of ${title} fails, naming both modules`, async () => {
        await assert.rejects(
          load({
            name,
            code,
            files: FAILURE_FILES
          }),
          error => {
            assert.match(String(error), message);
            assert.ok(String(error).includes(path.join("lib", `case-${folderCount}`, name)), String(error));
            return true;
          }
        );
      });
    }
  }

  it("the JavaScript that the engine lacks is there, and what is large is no global of the host", async () => {
    const before = ["Temporal", "Float16Array"].map(name => name in globalThis);
    assert.equal(
      await load({
        name: "every-api.js",
        code: EVERY_API
      }),
      EVERY_ANSWER
    );
    assert.deepEqual(
      ["Temporal", "Float16Array"].map(name => name in globalThis),
      before
    );
  });

  it("a frame of a TypeScript module names the line and the column of its source", async () => {
    const stack = await load({
      name: "frames.ts",
      code: `import { sep } from "node:path";
interface Panel {
  title: string;
}

export function fail(panel: Panel) {
  throw new Error(panel.title + sep);
}
export const result = (() => {
  try {
    fail({ title: "broken" });
  } catch (error) {
    return error.stack;
  }
})();
`
    });
    assert.match(String(stack), /frames\.ts:7:9\)/u);
    assert.match(String(stack), /frames\.ts:11:5/u);
  });

  it("a frame on the first line names its column, whatever the server put before it", async () => {
    const stack = await load({
      name: "first-line.js",
      code: `const made = new Error("first"); function unused() {} export const result = [made.stack, unused][0];`
    });
    assert.match(String(stack), /first-line\.js:1:14/u);
  });
});
