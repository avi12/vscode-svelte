import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import * as compile from "./compile.ts";

const PACKAGE_FOLDER = fileURLToPath(new URL("../../../..", import.meta.url));
/** The smallest WebAssembly module: its magic number and version. */
const EMPTY_WASM = Uint8Array.from([0, 97, 115, 109, 1, 0, 0, 0]);

const root = mkdtempSync(path.join(tmpdir(), "compile-"));
after(() =>
  rmSync(root, {
    recursive: true,
    force: true
  })
);

async function run({ name, query = "", content }: { name: string; query?: string; content: string | Uint8Array }) {
  const file = path.join(root, name).replaceAll("\\", "/");
  writeFileSync(file, content);
  const code = await compile.compileModule({
    id: `${file}${query}`,
    source: String(content),
    packageFolder: PACKAGE_FOLDER
  });
  const loaded: Record<string, unknown> = await import(`data:text/javascript,${encodeURIComponent(code)}`);
  return {
    file,
    loaded,
    value: loaded["default"]
  };
}

test("an asset is its path, as ?url is", async () => {
  for (const name of ["icon.svg", "words.txt"]) {
    const { file, value } = await run({
      name,
      content: "x"
    });
    assert.equal(value, file);
  }
});

test("?inline holds the file", async () => {
  const { value } = await run({
    name: "dot.svg",
    query: "?inline",
    content: "<svg/>"
  });
  assert.equal(value, `data:image/svg+xml;base64,${Buffer.from("<svg/>").toString("base64")}`);
});

test("JSON is what JSON.parse reads: a byte order mark goes, a __proto__ key is data", async () => {
  const text = '{ "__proto__": { "polluted": true }, "zero": -0, "text": "a\u2028b" }';
  const { value, loaded } = await run({
    name: "data.json",
    content: `\uFEFF${text}`
  });
  assert.deepEqual(value, JSON.parse(text));
  assert.ok(Object.hasOwn(Object(value), "__proto__"));
  assert.equal(Object(value).polluted, undefined);
  assert.ok(Object.is(loaded["zero"], -0));
  assert.equal(loaded["text"], "a\u2028b");
});

test("JSON that does not parse is told with its file", async () => {
  await assert.rejects(
    run({
      name: "broken.json",
      content: '{ "a": 1,, }'
    }),
    /broken\.json: Expected double-quoted property name/u
  );
});

test("?init instantiates a WebAssembly module", async () => {
  const { value } = await run({
    name: "empty.wasm",
    query: "?init",
    content: EMPTY_WASM
  });
  assert.ok(typeof value === "function");
  assert.ok((await value()) instanceof WebAssembly.Instance);
});

test("TSX is transpiled", async () => {
  const code = await compile.compileModule({
    id: path.join(root, "a.tsx").replaceAll("\\", "/"),
    source: "const size: number = 1;\nexport default size;",
    packageFolder: PACKAGE_FOLDER
  });
  assert.doesNotMatch(code, /: number/u);
});

test("what no host module can import says what to do instead", async () => {
  await assert.rejects(
    run({
      name: "a.wasm",
      content: EMPTY_WASM
    }),
    /\?init or \?url/u
  );
  await assert.rejects(
    run({
      name: "job.ts",
      query: "?worker",
      content: ""
    }),
    /job\.worker\.ts/u
  );
});
