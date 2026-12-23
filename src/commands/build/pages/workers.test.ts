import assert from "node:assert/strict";
import { resolveObjectURL } from "node:buffer";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import * as z from "zod";

import { builtPages } from "#testing/build/built-pages.ts";

/** The globals, where the test puts what a page or a worker has and Node lacks. */
const GLOBALS: Record<string, unknown> = globalThis;
const PAGE_URL = "vscode-webview://a-page/index.html";
const IMPORT = /^import "(?<file>[^"]+)";\n$/u;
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

/** The file that a worker's `blob:` URL imports, and what the worker answers. */
async function jobOf({ url }: Started) {
  assert.match(url, /^blob:/u, "a webview refuses a worker of its files' origin");
  const { file = "" } = IMPORT.exec((await resolveObjectURL(url)?.text()) ?? "")?.groups ?? {};
  const answers: string[] = [];
  GLOBALS["answers"] = answers;
  try {
    await import(file);
  } finally {
    delete GLOBALS["answers"];
  }
  return {
    file: path.basename(fileURLToPath(file)),
    answers
  };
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
      ["SharedWorker", { type: "module" }]
    ]
  );
  const [first] = started;
  assert.ok(first);
  const { file, answers } = await jobOf(first);
  assert.match(file, /^job-[\w-]+\.js$/u);
  assert.ok(existsSync(path.join(folder, file)));
  assert.deepEqual(answers, ["hello # from a note"]);
  // A shared worker is found by its URL, so each start of one module has the same
  assert.equal(new Set(started.map(({ url }) => url)).size, 1);
});

test("a worker's own worker starts from a blob: URL too", async context => {
  const { names, read } = await builtPages({
    context,
    files: {
      "entrypoints/panel/main.ts": 'import Outer from "./outer.ts?worker";\nnew Outer();\n',
      "entrypoints/panel/outer.ts": 'new Worker(new URL("./inner.ts", import.meta.url));\n',
      "entrypoints/panel/inner.ts": 'const text: string = "inner";\nglobalThis.postMessage(text);\n'
    }
  });
  const outer = names.find(name => name.startsWith("outer-")) ?? "";
  assert.match(read(outer), /createObjectURL[^]*inner-[\w-]+\.js/u);
  assert.ok(names.some(name => name.startsWith("inner-")));
});
