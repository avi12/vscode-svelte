// The transform of a page whose Vite config has no plugin of its own
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createContext, runInContext } from "node:vm";

import * as z from "zod/mini";

import { WORKER_BASE_NAME } from "#shared/vite/worker-urls.ts";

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
const SETTINGS = {
  root,
  folder: FOLDER,
  packageFolder: PACKAGE_FOLDER,
  hasPlugins: false,
  defines: {
    SHOUT: '"loud"'
  },
  polyfills: true,
  isRootAliased: true
};
process.env[PAGES_SETTINGS] = JSON.stringify(SETTINGS);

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

test("a deferred import is a plain one, as a build makes it, with the rest in its place", async () => {
  const source =
    '// import defer * as no from "./no.js"\nimport defer * as late from "./late.js";\nexport { late };\nexport const later = import.defer("./later.js");';
  assert.equal(
    codeOf(
      await made({
        file: "defers.js",
        source
      })
    ),
    source
      .replace("import defer * as late", "import       * as late")
      .replace('import.defer("./later.js")', 'import      ("./later.js")')
  );
  assert.match(
    codeOf(
      await made({
        file: "defers.ts",
        source: 'import defer * as late from "./late.ts";\nexport const one: number = late.one;'
      })
    ),
    /import \* as late from "\.\/late\.ts"/u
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

test("every import of a worker starts it from the one module that holds its URL", async () => {
  const made: Record<string, string> = {};
  for (const query of ["?worker", "?sharedworker", "?sharedworker&url="]) {
    made[query] = codeOf(
      await transform({
        id: `${FOLDER}/echo.ts${query}`,
        source: ""
      })
    );
    assert.match(made[query], /from "\.\/echo\.ts\?worker&url=";/u);
  }
  assert.match(made["?worker"] ?? "", /new Worker\(url, .*type: "module"/u);
  assert.match(made["?sharedworker"] ?? "", /new SharedWorker\(url, .*type: "module"/u);
});

test("a worker is one module, whose sources each know their own address, and all of them are its inputs", async () => {
  await mkdir(`${FOLDER}/parts`);
  await writeFile(`${FOLDER}/parts/late.ts`, "export const late: string = import.meta.url;");
  await writeFile(`${FOLDER}/parts/data.json`, '{ "name": "from json" }');
  await writeFile(`${FOLDER}/parts/note.txt`, "from text");
  const result = await made({
    file: "ping.ts",
    query: "?worker&url=",
    source: [
      'import data from "@/entrypoints/parts/data.json";',
      'import note from "./parts/note.txt" with { type: "text" };',
      'const { late } = await import("./parts/late.ts");',
      "const kind: string = late + data.name + note;",
      "self.name = kind;"
    ].join("\n")
  });
  const code = codeOf(result);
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

/** The script of a worker's module, which that has as a string. */
function scriptOf(moduleCode: string) {
  const [, script = ""] = /new Blob\(\[`[^`]*`, (?<script>".*")\], \{/u.exec(moduleCode) ?? [];
  return z.string().parse(JSON.parse(script));
}

test("a worker's own workers are text in its script, and their files its inputs too", async () => {
  await mkdir(`${FOLDER}/nested`);
  await writeFile(
    `${FOLDER}/nested/inner.ts`,
    'const said: string = "from inner";\nself.postMessage(said + import.meta.url);'
  );
  const result = await made({
    file: "outer.ts",
    query: "?worker&url=",
    source: [
      'import Inner from "./nested/inner.ts?worker";',
      "new Inner();",
      'new Worker(new URL("./nested/inner.ts", import.meta.url));'
    ].join("\n")
  });
  const script = scriptOf(codeOf(result));
  const texts: string[][] = [];
  const started: unknown[][] = [];
  runInContext(
    script,
    createContext({
      [WORKER_BASE_NAME]: "http://localhost:1/@file/",
      URL: {
        createObjectURL: () => "blob:inner"
      },
      Blob: class {
        constructor(parts: string[]) {
          texts.push(parts);
        }
      },
      Worker: class {
        constructor(...options: unknown[]) {
          started.push(options);
        }
      }
    })
  );
  assert.equal(JSON.stringify(started), JSON.stringify(Array(2).fill(["blob:inner", { type: "module" }])));
  assert.equal(texts.length, 1);
  const messages: string[] = [];
  runInContext(
    [...(texts[0] ?? [])].join(""),
    createContext({
      self: {
        postMessage: (text: string) => messages.push(text)
      }
    })
  );
  assert.deepEqual(messages, [`from innerhttp://localhost:1/@file/${FOLDER}/nested/inner.ts`]);
  assert.ok(result && "inputs" in result && result.inputs.includes(`${FOLDER}/nested/inner.ts`));
});

test("a worker has ahead of it what it uses and the oldest window lacks, unless the project wants no polyfill", async () => {
  const worker = {
    file: "sum.ts",
    query: "?worker&url=",
    source:
      "self.sums = [Math.sumPrecise([1e20, 0.1, -1e20]), String(Temporal.PlainDate.from('2026-12-24'))] as unknown[];"
  };
  const script = scriptOf(codeOf(await made(worker)));
  const scope = {
    sums: []
  };
  const window = createContext({
    self: scope
  });
  runInContext(`delete Math.sumPrecise; delete globalThis.Temporal;${script}`, window);
  assert.deepEqual([...scope.sums], [0.1, "2026-12-24"]);
  // The source is one line down, and its map says so
  assert.match(script, /^\(\(\)=>\{[^\n]*\n/u);

  process.env[PAGES_SETTINGS] = JSON.stringify({
    ...SETTINGS,
    polyfills: false
  });
  try {
    const refused = scriptOf(codeOf(await made(worker)));
    assert.doesNotMatch(refused, /PlainDateTime|defineProperty/u);
  } finally {
    process.env[PAGES_SETTINGS] = JSON.stringify(SETTINGS);
  }
});
