import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { createRequire, stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import type * as svelteCompiler from "svelte/compiler";
import * as z from "zod/mini";

import { acceptLatestSyntax } from "#shared/vite/svelte-syntax.ts";

const MODULE_URL = new URL("svelte-syntax.ts", import.meta.url).href;
const PACKAGE_FOLDER = fileURLToPath(new URL("../../..", import.meta.url));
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

/** A program of Node's, run to its end. */
async function run({ parameters, folder = PACKAGE_FOLDER }: { parameters: string[]; folder?: string }) {
  const { promise, resolve } = Promise.withResolvers<Output>();
  execFile(process.execPath, parameters, { cwd: folder }, (...[, stdout, stderr]) =>
    resolve({
      stdout,
      stderr
    })
  );
  return promise;
}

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
  return run({ parameters: [main] });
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

test("A bundled compiler that was loaded before takes it as well, and another copy of the module changes nothing", async () => {
  const main = path.join(scratch, "loaded.mjs");
  await writeFile(
    main,
    [
      'import { createRequire } from "node:module";',
      `const require = createRequire(${JSON.stringify(MODULE_URL)});`,
      'const compiler = require("svelte/compiler");',
      `const { acceptLatestSyntax } = await import("${MODULE_URL}");`,
      `const copy = await import("${MODULE_URL}?copy");`,
      "acceptLatestSyntax({ wrapping: compile => (...given) => ({ ...compile(...given), isWrapped: true }) });",
      "copy.acceptLatestSyntax();",
      "const made = compiler.compile('<script>function f() { using x = g(); }</script>', { filename: 'A.svelte' });",
      'console.log(made.isWrapped, /using x/u.test(made.js.code), require("svelte/compiler") === compiler);'
    ].join("\n")
  );
  const { stdout, stderr } = await run({ parameters: [main] });
  assert.equal(stdout.trim(), "true true true", stderr);
});

/** A file of this folder as the release compiles it. */
async function compiled(name: string) {
  const code = stripTypeScriptTypes(await readFile(new URL(`${name}.ts`, import.meta.url), "utf8"));
  return code.replace('"./svelte-syntax.ts"', '"./svelte-syntax.mjs"');
}

/** What the check says of each component of an extension that has this package installed as it is published. */
async function checked({ viteConfig, components }: { viteConfig: string; components: Record<string, string> }) {
  const folder = await realpath(await mkdtemp(path.join(scratch, "checked-")));
  const installed = path.join(folder, "node_modules/vscode-svelte");
  const files = {
    "package.json": '{ "type": "module" }',
    "tsconfig.json": JSON.stringify({
      compilerOptions: {
        module: "ESNext",
        moduleResolution: "bundler",
        lib: ["ESNext", "DOM", "DOM.Iterable"],
        types: [],
        skipLibCheck: true,
        allowJs: true
      },
      include: ["*.svelte"]
    }),
    "vite.config.ts": viteConfig,
    ...components,
    "node_modules/vscode-svelte/package.json": '{ "type": "module", "exports": { "./vite": "./latest-syntax.mjs" } }',
    "node_modules/vscode-svelte/latest-syntax.mjs": await compiled("latest-syntax"),
    "node_modules/vscode-svelte/svelte-syntax.mjs": await compiled("svelte-syntax")
  };
  await mkdir(installed, { recursive: true });
  await mkdir(path.join(folder, "node_modules/@sveltejs"));
  for (const [file, content] of Object.entries(files)) {
    await writeFile(path.join(folder, file), content);
  }

  const packages = {
    svelte: "node_modules/svelte",
    vite: "node_modules/vite",
    zod: "node_modules/zod",
    // The repository has it for its examples alone
    "@sveltejs/vite-plugin-svelte": "examples/counter-view/node_modules/@sveltejs/vite-plugin-svelte"
  };
  const links = Object.keys(packages).map(name => path.join(folder, "node_modules", name));
  for (const [i, target] of Object.values(packages).entries()) {
    await symlink(await realpath(path.join(PACKAGE_FOLDER, target)), links[i] ?? "", "junction");
  }

  try {
    const { stdout } = await run({
      parameters: [
        path.join(PACKAGE_FOLDER, "node_modules/svelte-check/bin/svelte-check"),
        "--tsconfig=tsconfig.json",
        "--diagnostic-sources=js,svelte",
        "--output=machine"
      ],
      folder
    });
    return Array.from(
      stdout.matchAll(/ERROR "(?<file>[^"]+)" (?<place>\d+:\d+) "(?<message>[^\n]*)"/gu),
      ([, file, place, message = ""]) => `${file} ${place} ${message.slice(0, message.indexOf(" is disposed"))}`
    );
  } finally {
    // The links go first, so nothing is removed through one
    await Promise.all(links.map(link => unlink(link)));
  }
}

test("svelte-check takes and refuses the same, once the Vite config has the plugin", async () => {
  const make = "const make = () => ({ n: 1, [Symbol.dispose]() {} });";
  const markup = "<p>{(() => { using file = make(); return file.n; })()}</p>";
  const inside = `${make}\nfunction open() { using file = make(); return file.n; }`;
  const errors = await checked({
    viteConfig: [
      'import { svelte } from "@sveltejs/vite-plugin-svelte";',
      'import { latestSyntax } from "vscode-svelte/vite";',
      "export default { plugins: [svelte(), latestSyntax()] };"
    ].join("\n"),
    components: {
      "Plain.svelte": `<script>\n${inside}\n</script>\n{open()}${markup}`,
      "Typed.svelte": `<script lang="ts">\n${inside}\n</script>\n{open()}${markup}`,
      "TopPlain.svelte": `<script>\n${make}\nusing file = make();\n</script>\n{file.n}`,
      "TopTyped.svelte": `<script lang="ts">\n${make}\nusing file = make();\n</script>\n{file.n}`
    }
  });
  assert.deepEqual(errors.toSorted(), [
    "TopPlain.svelte 3:1 `using` at the top level of a component",
    "TopTyped.svelte 3:1 `using` at the top level of a component"
  ]);
});
