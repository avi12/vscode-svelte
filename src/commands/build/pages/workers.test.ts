import assert from "node:assert/strict";
import { resolveObjectURL } from "node:buffer";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

import * as z from "zod";

import { builtPages } from "#testing/build/built-pages.ts";

/** The globals, where the test puts what a page or a worker has and Node lacks. */
const GLOBALS: Record<string, unknown> = globalThis;
const PAGE_URL = "vscode-webview://a-page/index.html";
/** A worker with what a copied file could not have: types, imports of source files, text by attribute. */
const JOB = [
  'import { greeting } from "./greeting.ts";',
  'import note from "./note.md" with { type: "text" };',
  "const ready: string = await Promise.resolve(greeting);",
  "globalThis.answers.push(`${ready} ${note}`);",
  ""
].join("\n");

const optionsSchema = z.object({
  type: z.string(),
  name: z.optional(z.string())
});

/** A worker a page started. */
interface Started {
  kind: string;
  url: string;
  options: z.infer<typeof optionsSchema>;
}

/** Runs a built page with stand-ins for what a page starts workers by, and returns the workers it started. */
async function workersOf(file: string) {
  const started: Started[] = [];
  function standIn(kind: string) {
    return class {
      constructor(url: string, options: unknown) {
        started.push({
          kind,
          url,
          options: optionsSchema.parse(options)
        });
      }
    };
  }

  // Node has none of these
  const globals = {
    Worker: standIn("Worker"),
    SharedWorker: standIn("SharedWorker"),
    location: {
      href: PAGE_URL
    }
  };
  Object.assign(GLOBALS, globals);
  try {
    await import(pathToFileURL(file).href);
  } finally {
    for (const name of Object.keys(globals)) {
      delete GLOBALS[name];
    }
  }
  return started;
}

/** What a worker answers, run from the text of its `blob:` URL, where it can import no file. */
async function answersOf({ url }: Started) {
  assert.match(url, /^blob:/u, "a webview refuses a worker of its files' origin");
  const script = (await resolveObjectURL(url)?.text()) ?? "";
  const answers: unknown[] = [];
  GLOBALS["answers"] = answers;
  try {
    await import(`data:text/javascript;base64,${Buffer.from(script).toString("base64")}`);
  } finally {
    delete GLOBALS["answers"];
  }
  return answers;
}

test("every way to start a worker starts the bundled worker from a blob: URL, as a module", async context => {
  const { folder } = await builtPages({
    context,
    files: {
      "entrypoints/panel/main.ts": [
        'import { startWorker as start } from "vscode-svelte/page";',
        'import Queried from "./job.ts?worker";',
        'import Inline from "./job.ts?worker&inline";',
        'import Shared from "./job.ts?sharedworker";',
        '// start(new URL("./not-a-file.ts", import.meta.url)) in a comment is no worker',
        'new Queried({ name: "queried" });',
        "new Inline();",
        "new Shared();",
        "new Shared();",
        'start(new URL("./job.ts", import.meta.url));',
        'new Worker(new URL("job.ts", import.meta.url), { name: "constructed" });',
        'new SharedWorker(new URL("./job.ts", import.meta.url));',
        'new SharedWorker(new URL("./job.ts", import.meta.url), "named");',
        ""
      ].join("\n"),
      "entrypoints/panel/job.ts": JOB,
      "entrypoints/panel/greeting.ts": 'export const greeting: string = "hello";\n',
      "entrypoints/panel/note.md": "# from a note"
    }
  });

  const started = await workersOf(path.join(folder, "panel.js"));
  assert.deepEqual(
    started.map(({ kind, options }) => [kind, options]),
    [
      [
        "Worker",
        {
          name: "queried",
          type: "module"
        }
      ],
      ["Worker", { type: "module" }],
      ["SharedWorker", { type: "module" }],
      ["SharedWorker", { type: "module" }],
      ["Worker", { type: "module" }],
      [
        "Worker",
        {
          name: "constructed",
          type: "module"
        }
      ],
      ["SharedWorker", { type: "module" }],
      [
        "SharedWorker",
        {
          name: "named",
          type: "module"
        }
      ]
    ]
  );
  const [first] = started;
  assert.ok(first);
  assert.deepEqual(await answersOf(first), ["hello # from a note"]);
  // A shared worker is found by its URL, so each start of one module has the same
  assert.equal(new Set(started.map(({ url }) => url)).size, 1);
});

test("a worker is one script: its dynamic imports, assets and own workers are in it", async context => {
  const { folder, names } = await builtPages({
    context,
    files: {
      // This process has no `document` to preload the chunks of a page in
      "vite.config.ts": [
        "export default { build: {",
        "  modulePreload: false,",
        '  rollupOptions: { output: { chunkFileNames: "parts/[name].js" } }',
        "} };",
        ""
      ].join("\n"),
      "entrypoints/panel/main.ts": 'const { start } = await import("./late.ts");\nstart();\n',
      "entrypoints/panel/late.ts": 'import Outer from "./outer.ts?worker";\nexport const start = () => new Outer();\n',
      "entrypoints/panel/outer.ts": [
        'import { SHARED } from "./shared.ts";',
        'import Inner from "./inner.ts?worker";',
        'const { text } = await import("./part.ts");',
        'const { protocol } = new URL("./model.bin", import.meta.url);',
        "globalThis.answers.push(text, SHARED, protocol, import.meta.url);",
        "globalThis.Worker = class { constructor(url) { globalThis.answers.push(url); } };",
        "new Inner();",
        ""
      ].join("\n"),
      "entrypoints/panel/shared.ts": 'export const SHARED: string = "shared";\n',
      "entrypoints/panel/part.ts":
        'import { SHARED } from "./shared.ts";\nexport const text: string = `late ${SHARED}`;\n',
      "entrypoints/panel/model.bin": "a model",
      "entrypoints/panel/inner.ts": 'const text: string = "inner";\nglobalThis.answers.push(text, import.meta.url);\n'
    }
  });
  assert.deepEqual(
    names.filter(name => /\.(?:js|bin)$/u.test(name)).map(name => name.replace(/-[\da-f]{8}\./u, ".")),
    ["outer.js", "panel.js"]
  );
  // The address of the script that starts it, below which the page's files are
  const base = pathToFileURL(path.join(folder, "parts/late.js")).href;
  const [outer] = await workersOf(path.join(folder, "panel.js"));
  assert.ok(outer);
  try {
    const [text, shared, protocol, address, inner] = await answersOf(outer);
    assert.deepEqual([text, shared, protocol, address], ["late shared", "shared", "data:", base]);
    const answers = await answersOf({
      kind: "Worker",
      url: String(inner),
      options: {
        type: "module"
      }
    });
    assert.deepEqual(answers, ["inner", base]);
  } finally {
    delete GLOBALS["Worker"];
  }
});

test("a page takes no polyfill for what only its worker uses", async context => {
  const { names, read } = await builtPages({
    context,
    files: {
      "entrypoints/panel/main.ts": 'import Sums from "./sums.ts?worker";\nnew Sums();\n',
      "entrypoints/panel/sums.ts": "globalThis.postMessage(Math.sumPrecise([1, 2]));\n"
    }
  });
  assert.deepEqual(
    names.filter(name => name.includes("polyfills")),
    []
  );
  assert.match(read(names.find(name => name.startsWith("sums-")) ?? ""), /defineProperty[^]*sumPrecise/u);
});

test("a worker holds its own source map, which would have no file beside a blob: URL", async context => {
  const { names, read } = await builtPages({
    context,
    files: {
      "vite.config.ts": "export default { build: { sourcemap: true } };\n",
      "entrypoints/panel/main.ts": 'import Job from "./job.ts?worker";\nnew Job();\n',
      "entrypoints/panel/job.ts": "\nconst url: string = import.meta.url;\nglobalThis.postMessage(url);\n"
    }
  });
  const script = read(names.find(name => /^job-.*\.js$/u.test(name)) ?? "");
  assert.match(script, /sourceMappingURL=data:application\/json/u);
  assert.deepEqual(
    names.filter(name => name.endsWith(".map")),
    ["panel.js.map"]
  );
});
