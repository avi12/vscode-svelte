import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { register } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { pathToFileURL } from "node:url";

let folder = "";

before(() => {
  register("./typescript-hook.ts", import.meta.url);
  folder = mkdtempSync(path.join(tmpdir(), "typescript-hook-"));
});

after(() => {
  rmSync(folder, {
    recursive: true,
    force: true
  });
});

/** Writes `files`, and imports the last one. */
async function run(files: Record<string, string>) {
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(path.join(folder, name), content);
  }
  const loaded: Record<string, unknown> = await import(
    pathToFileURL(path.join(folder, Object.keys(files).at(-1) ?? "")).href
  );
  return loaded["default"];
}

test("a text import is the file as it is, whatever the file is called", async () => {
  const typescript = "export const kind: string = 1;";
  assert.deepEqual(
    await run({
      "notes.txt": "\uFEFFone\u2028 `${two}`\r\n",
      "code.ts": typescript,
      "text.config.ts": `import notes from "./notes.txt" with { type: "text" };
import code from "./code.ts" with { type: "text" };
const { default: again } = await import("./notes.txt", { with: { type: "text" } });
export default [notes, code, again === notes] as unknown[];
`
    }),
    ["one\u2028 `${two}`\r\n", typescript, true]
  );
});

test("a .ts file runs without its types, and JSON is left to Node", async () => {
  assert.deepEqual(
    await run({
      "data.json": `{ "a": 1 }`,
      "json.config.ts": `import data from "./data.json" with { type: "json" };
const value: unknown = data;
export default value;
`
    }),
    { a: 1 }
  );
});
