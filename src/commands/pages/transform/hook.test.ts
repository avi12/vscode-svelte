// The transform of a page whose Vite config has no plugin of its own
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import { transform } from "./hook.ts";
import { PAGES_SETTINGS } from "./settings.ts";

const PACKAGE_FOLDER = fileURLToPath(new URL("../../../..", import.meta.url));
const root = (await realpath(await mkdtemp(path.join(tmpdir(), "pages-transform-")))).replaceAll("\\", "/");
const FOLDER = `${root}/entrypoints`;
const VITE = `${root}/node_modules/vite`;
await mkdir(`${root}/node_modules`);
await symlink(await realpath(path.join(PACKAGE_FOLDER, "node_modules/vite")), VITE, "junction");
await mkdir(FOLDER);
await writeFile(`${root}/package.json`, "{}");
after(async () => {
  // The link goes first, so nothing is removed through it
  await unlink(VITE);
  await rm(root, {
    recursive: true,
    force: true,
    maxRetries: 10
  });
});
process.env[PAGES_SETTINGS] = JSON.stringify({
  root,
  folder: FOLDER,
  packageFolder: PACKAGE_FOLDER,
  hasPlugins: false,
  defines: {
    SHOUT: '"loud"'
  },
  isRootAliased: true
});

/** What the transform makes of a file, which is written first. */
async function made({ file, source, query = "" }: { file: string; source: string; query?: string }) {
  await writeFile(`${FOLDER}/${file}`, source);
  return transform({
    id: `${FOLDER}/${file}${query}`,
    source
  });
}

function codeOf(result: Awaited<ReturnType<typeof transform>>) {
  assert.ok(result && "code" in result);
  return result.code;
}

test("takes the types off a script and keeps its source map; leaves the rest to the server", async () => {
  const code = codeOf(
    await made({
      file: "typed.ts",
      source: "interface Gone { x: number }\n\nenum Kind { FIRST = 1 }\nexport const one: number = Kind.FIRST + SHOUT;"
    })
  );
  assert.doesNotMatch(code, /interface|: number/u);
  assert.match(code, /"loud"/u);
  const [, encoded = ""] = code.split("base64,");
  const map = JSON.parse(Buffer.from(encoded, "base64").toString());
  assert.deepEqual(map.sources, ["typed.ts"]);
  assert.equal(
    await made({
      file: "plain.js",
      source: "export const one = 1;"
    }),
    undefined
  );
  assert.equal(
    await made({
      file: "broken.ts",
      source: "export const one: = 1;"
    }),
    undefined
  );
});

test("a script that starts a worker by its neighbour's address imports the bundled worker instead", async () => {
  await writeFile(`${FOLDER}/echo.ts`, "");
  const code = codeOf(
    await made({
      file: "starts.ts",
      source: [
        'import { startWorker as begin } from "vscode-svelte/page";',
        'export const first: Worker = begin(new URL("echo.ts", import.meta.url));',
        'export const second = new Worker(new URL("@/entrypoints/echo.ts", import.meta.url), { name: "second" });',
        'export const data = new URL("./data.json", import.meta.url);'
      ].join("\n")
    })
  );
  assert.match(code, /import (?<name>\w+) from "\.\/echo\.ts\?worker&url=";[^]*/u);
  assert.match(code, /import \w+ from "@\/entrypoints\/echo\.ts\?worker&url=";/u);
  assert.match(code, /begin\(__vscodeSvelteWorker0\)/u);
  assert.match(code, /new URL\("\.\/data\.json", import\.meta\.url\)/u);
  assert.match(
    codeOf(
      await made({
        file: "imports.ts",
        source: 'import url from "./echo.ts?worker&url";\nexport const address: string = url;'
      })
    ),
    /"\.\/echo\.ts\?worker&url="/u
  );
});

test("a worker is one module, whose sources each know their own address, and all of them are its inputs", async () => {
  await mkdir(`${FOLDER}/parts`);
  await writeFile(`${FOLDER}/parts/late.ts`, "export const late: string = import.meta.url;");
  await writeFile(`${FOLDER}/parts/data.json`, '{ "name": "from json" }');
  await writeFile(`${FOLDER}/parts/note.txt`, "from text");
  const result = await made({
    file: "ping.ts",
    query: "?sharedworker&url=",
    source: [
      'import data from "@/entrypoints/parts/data.json";',
      'import note from "./parts/note.txt" with { type: "text" };',
      'const { late } = await import("./parts/late.ts");',
      "const kind: string = late + data.name + note;",
      "self.name = kind;"
    ].join("\n")
  });
  const code = codeOf(result);
  assert.match(code, /export default url;$/u);
  assert.match(code, /from json[^]*from text/u);
  assert.ok(code.includes(`\\"${FOLDER}/parts/late.ts\\"`));
  assert.doesNotMatch(code, /import\(|: string/u);
  assert.ok(result && "inputs" in result);
  const names = ["parts/data.json", "parts/late.ts", "parts/note.txt", "ping.ts"];
  assert.deepEqual(
    result.inputs.toSorted(),
    names.map(name => `${FOLDER}/${name}`)
  );
});
