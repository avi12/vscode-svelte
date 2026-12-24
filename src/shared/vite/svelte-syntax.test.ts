import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import type * as svelteCompiler from "svelte/compiler";
import * as z from "zod/mini";

import { acceptLatestSyntax } from "#shared/vite/svelte-syntax.ts";

const MODULE_URL = new URL("svelte-syntax.ts", import.meta.url).href;
const errorSchema = z.object({
  name: z.string(),
  message: z.string(),
  code: z.string(),
  start: z.object({
    line: z.number(),
    column: z.number()
  }),
  frame: z.string()
});

interface Output {
  stdout: string;
  stderr: string;
}

const scratch = await mkdtemp(path.join(tmpdir(), "svelte-syntax-"));
after(() => rm(scratch, { recursive: true }));

acceptLatestSyntax();
const require = createRequire(import.meta.url);
const bundled: typeof svelteCompiler = require("svelte/compiler");
const asModules: typeof svelteCompiler = await import("svelte/compiler");
/** The copy `dev` compiles with, and the one `@sveltejs/vite-plugin-svelte` does. */
const compilers = [
  ["bundled", bundled],
  ["as ES modules", asModules]
] as const;

/** A program run with the hook of a made-up Svelte, whose files are given by their path in the package. */
async function runWithSvelte({
  name,
  files,
  program
}: {
  name: string;
  files: Record<string, string>;
  program: string;
}) {
  const folder = path.join(scratch, name, "svelte");
  for (const [file, content] of Object.entries({
    "package.json": '{ "type": "module" }',
    ...files
  })) {
    await mkdir(path.dirname(path.join(folder, file)), { recursive: true });
    await writeFile(path.join(folder, file), content);
  }

  const main = path.join(scratch, name, "main.mjs");
  const entry = pathToFileURL(path.join(folder, "src/compiler/index.js")).href;
  await writeFile(
    main,
    [
      `import { acceptLatestSyntax } from "${MODULE_URL}";`,
      "acceptLatestSyntax();",
      "acceptLatestSyntax();",
      `const svelte = await import("${entry}");`,
      program
    ].join("\n")
  );
  const { promise, resolve } = Promise.withResolvers<Output>();
  execFile(
    process.execPath,
    [main],
    { cwd: fileURLToPath(new URL("../../..", import.meta.url)) },
    (...[, stdout, stderr]) =>
      resolve({
        stdout,
        stderr
      })
  );
  return promise;
}

for (const [kind, { compile, compileModule }] of compilers) {
  const functions = [
    "function open() { using file = make(); return file.n; }",
    "async function later() { await using file = make(); }",
    "function each() { for (using file of files) { file.n; } }",
    "$effect(() => { using file = make(); });",
    "{ using file = make(); }"
  ].join("\n");

  test(`Svelte ${kind}: using works in functions, effects, blocks and loops of a component`, () => {
    for (const script of ["<script>", '<script lang="ts">']) {
      const { js } = compile(
        `${script}\n${functions}\n</script>\n<p>{(() => { using file = make(); return file.n; })()}</p>`,
        {
          filename: "App.svelte"
        }
      );
      assert.equal(js.code.match(/\busing file\b/gu)?.length, 6, js.code);
      assert.match(js.code, /await using file = make\(\)/u);
    }
  });

  test(`Svelte ${kind}: using works at the top level of a module script and of a rune module`, () => {
    const { js } = compile("<script module>\n\tusing file = make();\n\tawait using other = make();\n</script>", {
      filename: "App.svelte"
    });
    assert.match(js.code, /using file = make\(\);\s+await using other = make\(\)/u);
    const compiled = compileModule("using file = make();\nexport let n = $state(file.n);\n", {
      filename: "state.svelte.js"
    });
    assert.match(compiled.js.code, /using file = make\(\)/u);
  });

  test(`Svelte ${kind}: using at the top level of an instance script says what to do, where it stands`, () => {
    for (const kindOfOpening of ["using", "await using"]) {
      const opening = `${kindOfOpening} file = make()`;
      const source = `\uFEFF<p>hi</p>\n<script lang="ts">\n\tconst n: number = 1;\n\t${opening};\n</script>\n`;
      assert.throws(
        () => compile(source, { filename: "App.svelte" }),
        (error: unknown) => {
          const { name, code, message, start, frame } = z.parse(errorSchema, error);
          assert.deepEqual([name, code, start.line, start.column], ["CompileError", "using_at_top_level", 4, 1]);
          assert.equal(
            message,
            `\`${kindOfOpening}\` at the top level of a component is disposed as soon as the component is set up (line 4): make the resource in an $effect that returns its cleanup, or write \`${kindOfOpening}\` inside the function that needs it`
          );
          assert.match(frame, /^4: \tusing|^4: \tawait using/mu);
          return true;
        }
      );
    }
  });
}

test("Errors of the parser stay Svelte's", () => {
  assert.throws(() => bundled.compile("<script>\n\tlet 1;\n</script>", { filename: "App.svelte" }), {
    code: "js_parse_error",
    message: /^The keyword 'let' is reserved/u
  });
});

const compileFunctions = [
  "export function compile(source) { return { js: { code: source }, ast: {} }; }",
  "export function compileModule(source) { return { js: { code: source }, ast: {} }; }"
].join("\n");

test("A Svelte that asks for the latest version by itself is left as it is", async () => {
  const { stdout, stderr } = await runWithSvelte({
    name: "newer",
    files: {
      "src/compiler/index.js": `export { asked } from "./phases/1-parse/acorn.js";\n${compileFunctions}`,
      "src/compiler/phases/1-parse/acorn.js": 'export const asked = [{ ecmaVersion: 18 }, { ecmaVersion: "latest" }];'
    },
    program: "console.log(JSON.stringify(svelte.asked));"
  });
  assert.equal(stdout.trim(), '[{"ecmaVersion":18},{"ecmaVersion":"latest"}]');
  assert.doesNotMatch(stderr, /does not know this Svelte/u);
});

test("A Svelte of another shape is left as it is, with one warning", async () => {
  const { stdout, stderr } = await runWithSvelte({
    name: "other",
    files: {
      "src/compiler/index.js": "const compile = () => 1;\nexport { compile };",
      "src/compiler/other.js": ""
    },
    program: "console.log(String(svelte.compile()));"
  });
  assert.equal(stdout.trim(), "1");
  assert.equal(stderr.match(/does not know this Svelte/gu)?.length, 1, stderr);
});
