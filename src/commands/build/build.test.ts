import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire, isBuiltin } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { compileFunction, runInNewContext } from "node:vm";

import { PAGES_OUT_FOLDER } from "#shared/protocol.ts";

import { minifyByDefault } from "./minify.ts";

const CLI = fileURLToPath(new URL("../../cli.ts", import.meta.url));
/** What `import()` loads that Vite by. */
const VITE_ENTRY = import.meta.resolve("vite");
/** This repository's Vite, which the fixture uses as its own. */
const VITE = fileURLToPath(new URL("../../../node_modules/vite", import.meta.url));

/**
 * A tiny extension: a host entrypoint that uses `vscode`, a Node builtin and a dependency, and plain TypeScript pages, two
 * of which share a styled module.
 */
const FIXTURE: Readonly<Record<string, string>> = {
  "package.json": JSON.stringify({
    name: "fixture",
    publisher: "test",
    version: "0.0.1",
    type: "module",
    main: "dist/extension.cjs"
  }),
  "node_modules/fixture-dependency/package.json": JSON.stringify({
    name: "fixture-dependency",
    type: "module",
    exports: "./index.js"
  }),
  "node_modules/fixture-dependency/index.js": 'export const greeting = "hello from a dependency";\n',
  "utils/farewell.ts": 'export const farewell = "bye from utils";\n',
  "public/logo.svg": "<svg/>\n",
  "public/data/words.json": "[]\n",
  "entrypoints/greet.ts": [
    'import { farewell } from "@/utils/farewell.ts";',
    'import path from "node:path";',
    'import * as vscode from "vscode";',
    'import { greeting } from "fixture-dependency";',
    "export default {",
    '  kind: "extension",',
    "  activate() {",
    "    vscode.window.showInformationMessage(path.join(greeting, farewell));",
    "    return { greeted: true };",
    "  }",
    "};",
    ""
  ].join("\n"),
  // Throws while loading, which must not stop the other entrypoint
  "entrypoints/broken/index.ts": 'throw new Error("broken entrypoint");\nexport default {};\n',
  // Neither is an entrypoint
  "entrypoints/greet.test.ts": 'throw new Error("a test");\n',
  "entrypoints/vite.config.ts": 'throw new Error("a config");\n',
  "entrypoints/shared.css": ".shared { color: red }\n",
  "entrypoints/shared.ts":
    'import "./shared.css";\nexport function mount(text: string) {\n  document.body.append(text);\n}\n',
  "entrypoints/counter/counter.css": '.counter { color: blue; background: url("/logo.svg") }\n',
  "entrypoints/counter/main.ts": 'import { mount } from "../shared.ts";\nimport "./counter.css";\nmount("counter");\n',
  "entrypoints/settings/main.ts": 'import { mount } from "../shared.ts";\nmount("settings");\n',
  "entrypoints/plain/main.ts": 'import { farewell } from "@/utils/farewell.ts";\ndocument.body.append(farewell);\n',
  // A folder without a page entry is no page
  "entrypoints/parts/part.ts": "export const part = 1;\n",
  // Left from an earlier build
  [`${PAGES_OUT_FOLDER}/stale.js`]: "\n"
};

function writeFixture(root: string) {
  for (const [file, content] of Object.entries(FIXTURE)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  symlinkSync(VITE, path.join(root, "node_modules/vite"), "junction");
}

/** Runs the CommonJS `code` and returns its exports and the modules it required. */
function runCommonJs(code: string) {
  const required: string[] = [];
  const require = createRequire(import.meta.url);
  const module: { exports: Record<string, unknown> } = {
    exports: {}
  };
  compileFunction(code, ["module", "exports", "require"])(module, module.exports, (id: string) => {
    required.push(id);
    return id === "vscode"
      ? {
          window: {
            showInformationMessage() {}
          }
        }
      : require(id);
  });
  return {
    exports: module.exports,
    required
  };
}

test("build bundles the host into CommonJS and each page into its own script and stylesheet", async context => {
  const root = mkdtempSync(path.join(tmpdir(), "vscode-svelte-build-"));
  context.after(() =>
    rmSync(root, {
      recursive: true,
      force: true
    })
  );
  writeFixture(root);

  const { status, stdout, stderr } = spawnSync(process.execPath, ["--no-warnings", CLI, "build"], {
    cwd: root,
    encoding: "utf8"
  });
  assert.equal(status, 0, stderr);
  assert.match(stdout, /^Host: dist[\\/]extension\.cjs \(\d+\.\d KiB\)$/m);
  assert.match(stdout, /^Pages: counter, plain, settings in out[\\/]pages$/m);

  const host = readFileSync(path.join(root, "dist/extension.cjs"), "utf8");
  assert.match(host, /hello from a dependency/);
  const { exports, required } = runCommonJs(host);
  const activate = exports["activate"];
  assert.ok(typeof activate === "function");
  const logged = context.mock.method(console, "error", () => {});
  assert.deepEqual(await activate({ subscriptions: [] }), { greeted: true });
  assert.match(String(logged.mock.calls[0]?.arguments), /broken[^]*broken entrypoint/);
  assert.match(host, /bye from utils/);
  assert.ok(required.includes("vscode"));
  assert.deepEqual(
    required.filter(id => id !== "vscode" && !isBuiltin(id)),
    []
  );

  const out = path.join(root, PAGES_OUT_FOLDER);
  function read(file: string) {
    return readFileSync(path.join(out, file), "utf8");
  }

  assert.match(read("counter.js"), /from\s*["']\.\/shared-[\w-]+\.js["']/);
  assert.ok(existsSync(path.join(out, "plain.js")));
  assert.ok(existsSync(path.join(out, "settings.js")));
  assert.match(read("counter.css"), /\.shared\b[^]*\.counter\b/);
  assert.match(read("settings.css"), /\.shared\b/);
  assert.doesNotMatch(read("settings.css"), /\.counter\b/);
  assert.match(read("plain.js"), /bye from utils/);
  assert.match(read("counter.css"), /url\(\.\/logo\.svg\)/);
  assert.equal(read("logo.svg"), "<svg/>\n");
  assert.equal(read("data/words.json"), "[]\n");
  for (const absent of ["plain.css", "parts.js", "broken.js", "stale.js"]) {
    assert.ok(!existsSync(path.join(out, absent)), absent);
  }
});

test("build ships the public files of an extension without pages", context => {
  const root = mkdtempSync(path.join(tmpdir(), "vscode-svelte-public-"));
  context.after(() =>
    rmSync(root, {
      recursive: true,
      force: true
    })
  );
  const files = {
    "package.json": FIXTURE["package.json"] ?? "",
    "entrypoints/hello.ts": 'export default { kind: "extension", activate() {} };\n',
    "public/logo.svg": "<svg/>\n"
  };
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }

  const { status, stderr } = spawnSync(process.execPath, ["--no-warnings", CLI, "build"], {
    cwd: root,
    encoding: "utf8"
  });
  assert.equal(status, 0, stderr);
  assert.ok(existsSync(path.join(root, PAGES_OUT_FOLDER, "logo.svg")));
});

test("build writes a bundle for the web extension host when the manifest names a browser entry", async context => {
  const root = mkdtempSync(path.join(tmpdir(), "vscode-svelte-web-"));
  context.after(() =>
    rmSync(root, {
      recursive: true,
      force: true
    })
  );
  const files = {
    "package.json": JSON.stringify({
      name: "fixture",
      publisher: "test",
      version: "0.0.1",
      type: "module",
      main: "dist/extension.cjs",
      browser: "dist/web/extension.cjs",
      extensionKind: ["workspace", "web"]
    }),
    "entrypoints/hello.ts": [
      'import * as vscode from "vscode";',
      "export default {",
      '  kind: "extension",',
      '  activate() { vscode.window.showInformationMessage(process.env["NODE_ENV"] ?? "none"); return { web: true }; }',
      "};",
      ""
    ].join("\n")
  };
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  mkdirSync(path.join(root, "node_modules"));
  symlinkSync(VITE, path.join(root, "node_modules/vite"), "junction");

  const { status, stdout, stderr } = spawnSync(process.execPath, ["--no-warnings", CLI, "build"], {
    cwd: root,
    encoding: "utf8"
  });
  assert.equal(status, 0, stderr);
  assert.match(stdout, /^Host: dist[\\/]extension\.cjs /m);
  assert.match(stdout, /^Host \(web\): dist[\\/]web[\\/]extension.cjs /m);

  const web = readFileSync(path.join(root, "dist/web/extension.cjs"), "utf8");
  const { exports, required } = runCommonJs(web);
  assert.ok(typeof exports["activate"] === "function");
  assert.deepEqual(required, ["vscode"]);
  assert.doesNotMatch(web, /process\.env/);
  // The host fetches the entry with `.js` put on it
  assert.equal(readFileSync(path.join(root, "dist/web/extension.cjs.js"), "utf8"), web);
});

test("build stops a web bundle at a Node builtin, naming the module that imports it", context => {
  const root = mkdtempSync(path.join(tmpdir(), "vscode-svelte-builtin-"));
  context.after(() =>
    rmSync(root, {
      recursive: true,
      force: true
    })
  );
  const files = {
    "package.json": JSON.stringify({
      name: "fixture",
      publisher: "test",
      version: "0.0.1",
      type: "module",
      browser: "dist/web/extension.cjs"
    }),
    "entrypoints/hello.ts": 'import "../utils/read.ts";\nexport default { kind: "extension", activate() {} };\n',
    "utils/read.ts": 'import { readFileSync } from "node:fs";\nconsole.log(readFileSync);\n'
  };
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  mkdirSync(path.join(root, "node_modules"));
  symlinkSync(VITE, path.join(root, "node_modules/vite"), "junction");

  const { status, stderr } = spawnSync(process.execPath, ["--no-warnings", CLI, "build"], {
    cwd: root,
    encoding: "utf8"
  });
  assert.notEqual(status, 0);
  assert.match(stderr, /utils\/read\.ts imports the Node builtin "node:fs"/);
});

test("a web bundle registers a request entrypoint where there is no Node", async context => {
  const root = mkdtempSync(path.join(tmpdir(), "vscode-svelte-web-request-"));
  context.after(() =>
    rmSync(root, {
      recursive: true,
      force: true
    })
  );
  const files = {
    "package.json": JSON.stringify({
      name: "fixture",
      publisher: "test",
      version: "0.0.1",
      type: "module",
      browser: "dist/web/extension.cjs"
    }),
    // The documentation a built extension brings by itself needs `vscode`, which this realm does not have
    "vscode-svelte.config.ts": "export const config = { cssKeywords: false, htmlAttributes: false };",
    "entrypoints/download.ts":
      'export default { kind: "request", id: "download", connect() { console.log("connected"); }, onResponse() {} };'
  };
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  mkdirSync(path.join(root, "node_modules"));
  symlinkSync(VITE, path.join(root, "node_modules/vite"), "junction");
  const { status, stderr } = spawnSync(process.execPath, ["--no-warnings", CLI, "build"], {
    cwd: root,
    encoding: "utf8"
  });
  assert.equal(status, 0, stderr);

  // A realm of its own, which has no `process` and no Node builtins, as a web worker has none
  const logged: unknown[] = [];
  const module: { exports: Record<string, unknown> } = {
    exports: {}
  };
  runInNewContext(readFileSync(path.join(root, "dist/web/extension.cjs"), "utf8"), {
    module,
    exports: module.exports,
    require: () => ({}),
    console: {
      log: (message: unknown) => logged.push(message),
      error: (...parts: unknown[]) => logged.push(...parts)
    }
  });
  const activate = module.exports["activate"];
  assert.ok(typeof activate === "function");
  await activate({ subscriptions: [] });
  assert.deepEqual(logged, ["connected"]);
});

test("build minifies unless hostConfigFile says otherwise", async () => {
  const vite = await import(VITE_ENTRY);
  const root = mkdtempSync(path.join(tmpdir(), "vscode-svelte-minify-"));
  try {
    writeFileSync(path.join(root, "entry.js"), "export class KeptName {}\n");
    async function bundled(userConfig: string) {
      writeFileSync(path.join(root, "host.config.mjs"), `export default ${userConfig};\n`);
      const { output } = [
        await vite.build({
          root,
          configFile: path.join(root, "host.config.mjs"),
          logLevel: "silent",
          plugins: [minifyByDefault()],
          build: {
            ssr: "entry.js",
            write: false
          }
        })
      ].flat()[0];
      return String(output[0].code);
    }
    const kept = /var KeptName = class/u;
    assert.doesNotMatch(await bundled("{}"), kept);
    assert.match(await bundled("{ build: { minify: false } }"), kept);
  } finally {
    rmSync(root, {
      recursive: true,
      force: true
    });
  }
});
