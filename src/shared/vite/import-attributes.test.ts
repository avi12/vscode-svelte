import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { compileFunction } from "node:vm";

import type { InlineConfig } from "vite";
import * as z from "zod";

import { importAttributes } from "./import-attributes.ts";
import { importHostVite } from "./own-vite.ts";

const BYTE_ORDER_MARK = "\uFEFF";
/** Of each kind Vite would compile, inline or refuse; the text has what a string literal must escape. */
const TEXTS: Readonly<Record<string, string>> = {
  "note.txt": 'a "line" of `text`\u2028 with ${this} and \\ in it\n',
  "marked.txt": "after the mark",
  "words.json": '{ "greeting": "hi", "__proto__": { "polluted": true } }\n',
  "style.css": ".a { color: red }\n",
  "page.html": "<script>1</script>\n",
  "script.js": "throw new Error('it ran');\n",
  "types.ts": "type Name = string;\n",
  "readme.md": "# Title\n",
  "query.sql": "SELECT 1;\n",
  "icon.svg": "<svg/>\n"
};
const FILES: Readonly<Record<string, string>> = {
  ...TEXTS,
  "marked.txt": BYTE_ORDER_MARK + TEXTS["marked.txt"],
  "app.webmanifest": '{ "name": "app" }\n',
  "dot.png": "not really a picture",
  "sheet.css": '.b { background: url("./dot.png") }\n'
};

const folder = mkdtempSync(path.join(tmpdir(), "vscode-svelte-import-attributes-"));
for (const [name, content] of Object.entries(FILES)) {
  writeFileSync(path.join(folder, name), content);
}

after(() =>
  rmSync(folder, {
    recursive: true,
    force: true
  })
);

const outputSchema = z.tuple([z.looseObject({ output: z.tuple([z.looseObject({ code: z.string() })], z.unknown()) })]);
let count = 0;

/** What the module exports, bundled as CommonJS with the plugin. */
async function run({
  source,
  isPage,
  build = { ssr: true },
  scope = {}
}: {
  source: string;
  isPage?: boolean;
  build?: InlineConfig["build"];
  /** What the bundle finds as globals. */
  scope?: Readonly<Record<string, unknown>>;
}) {
  count++;
  const entry = path.join(folder, "entries", `entry-${count}.ts`);
  mkdirSync(path.dirname(entry), { recursive: true });
  writeFileSync(entry, source);
  const { build: bundle } = await importHostVite();
  const built = await bundle({
    root: folder,
    configFile: false,
    logLevel: "silent",
    plugins: [importAttributes(isPage === undefined ? {} : { isPage })],
    build: {
      write: false,
      assetsInlineLimit: Number.MAX_SAFE_INTEGER,
      ...build,
      rollupOptions: {
        input: entry,
        preserveEntrySignatures: "strict",
        output: {
          format: "cjs",
          codeSplitting: false
        }
      }
    }
  });
  const [{ output }] = outputSchema.parse([built].flat());
  const exports: Record<string, unknown> = {};
  const module = {
    exports
  };
  compileFunction(output[0].code, ["module", "exports", ...Object.keys(scope)])(
    module,
    module.exports,
    ...Object.values(scope)
  );
  return module.exports;
}

for (const [host, build] of Object.entries({
  node: {
    ssr: true
  },
  web: {
    lib: {
      entry: "unused",
      formats: ["cjs"]
    }
  }
} satisfies Record<string, InlineConfig["build"]>)) {
  test(`type "text" is the file's text whatever its extension, in a ${host} build`, async () => {
    const names = Object.keys(TEXTS);
    const { texts, lazy } = await run({
      build,
      source: [
        ...names.map((name, index) => `import text${index} from "../${name}" with { type: "text" };`),
        `export const texts = [${names.map((_name, index) => `text${index}`).join(", ")}];`,
        `export const lazy = Promise.all([${names
          .map(name => `import("../${name}", { with: { type: "text" } })`)
          .join(", ")}]);`
      ].join("\n")
    });
    assert.deepEqual(texts, Object.values(TEXTS));
    const namespaces = z.array(z.looseObject({ default: z.string() })).parse(await lazy);
    assert.deepEqual(
      namespaces.map(namespace => ({ ...namespace })),
      Object.values(TEXTS).map(text => ({ default: text }))
    );
  });
}

test('type "json" is the parsed value whatever the extension, and exports nothing else', async () => {
  const { app, words, text, same, plain, lazy } = await run({
    source: [
      'import app from "../app.webmanifest" with { type: "json" };',
      'import * as words from "../words.json" with { type: "json" };',
      'import again from "../words.json" with { type: "json" };',
      'import text from "../words.json" with { type: "text" };',
      'import { greeting } from "../words.json";',
      "export { app, words, text, greeting as plain };",
      "export const same = words.default === again;",
      'export const lazy = import("../words.json", { with: { type: "json" } });'
    ].join("\n")
  });
  const parsed = JSON.parse(TEXTS["words.json"] ?? "");
  assert.deepEqual(app, { name: "app" });
  assert.deepEqual(Object.keys(Object(words)), ["default"]);
  assert.deepEqual(Object(words).default, parsed);
  assert.ok(Object.hasOwn(Object(words).default, "__proto__"), "a __proto__ key is data");
  assert.equal(text, TEXTS["words.json"]);
  assert.equal(same, true, "one module, whoever imports it");
  assert.equal(plain, "hi", "without the attribute its keys stay named exports");
  assert.deepEqual(Object.keys(Object(await lazy)), ["default"]);
});

test('type "css" is a CSSStyleSheet whose relative urls resolve, in a page alone', async () => {
  /** Keeps what it is given. */
  class CSSStyleSheet {
    text = "";
    replaceSync(text: string) {
      this.text = text;
    }
  }
  const source = 'import sheet from "../sheet.css" with { type: "css" };\nexport { sheet };\n';
  const { sheet } = await run({
    source,
    build: {},
    scope: {
      CSSStyleSheet
    }
  });
  assert.ok(sheet instanceof CSSStyleSheet);
  assert.match(sheet.text, /url\(["']?data:image\/png/u);
  await assert.rejects(
    run({
      source,
      isPage: false
    }),
    /entries\/entry-\d+\.ts imports "\.\.\/sheet\.css" with \{ type: "css" \}.*only a page/su
  );
});

test("a name that the value of a file does not export stops the build, and the message names the file", async () => {
  await assert.rejects(
    run({ source: 'import { greeting } from "../words.json" with { type: "json" };\nexport { greeting };\n' }),
    /entries\/entry-\d+\.ts imports \{ greeting \} from "\.\.\/words\.json" with \{ type: "json" \}.*`greeting` from `value`/su
  );
  await assert.rejects(
    run({ source: 'export { greeting as hello } from "../words.json" with { type: "json" };\n' }),
    /imports \{ greeting \} from "\.\.\/words\.json"/u
  );
  const { greeting } = await run({
    source: 'export { default as greeting } from "../words.json" with { type: "json" };\n'
  });
  assert.deepEqual(Object.keys(Object(greeting)), ["greeting", "__proto__"]);
});

test("an import() whose attributes a build cannot read stops it and says to write them", async () => {
  for (const options of ["options", "{ with: attributes }", '{ with: { ["type"]: kind } }']) {
    await assert.rejects(
      run({
        source: [
          'const kind: string = "text";',
          "const attributes = { type: kind };",
          "const options = { with: attributes };",
          `export const text = [kind, attributes, options, import("../query.sql", ${options})];`,
          ""
        ].join("\n")
      }),
      /entries\/entry-\d+\.ts imports "\.\.\/query\.sql".*write `import\("\.\.\/query\.sql", \{ with: \{ type: "text" \} \}\)`/su,
      options
    );
  }
});

test("an import() of an address known at run time keeps its options, beside an import with attributes", async () => {
  const { load } = await run({
    source: [
      'import query from "../query.sql" with { type: "text" };',
      "export const load = (address: string, options: ImportCallOptions) => [query, () => import(address, options)];",
      ""
    ].join("\n")
  });
  assert.equal(typeof load, "function");
});

test("an unknown type and a file of another kind stop the build and name the module", async () => {
  await assert.rejects(
    run({ source: 'import x from "../note.txt" with { type: "nonsense" };\nexport { x };\n' }),
    /entries\/entry-\d+\.ts imports "\.\.\/note\.txt" with \{ type: "nonsense" \}.*"text" or "json" or "css"/su
  );
  await assert.rejects(
    run({ source: 'import x from "../script.js" with { type: "json" };\nexport { x };\n' }),
    /script\.js is imported with \{ type: "json" \}, but is no JSON/u
  );
});
