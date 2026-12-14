import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { pathToFileURL } from "node:url";
import { createContext, runInContext } from "node:vm";

import { buildExtension } from "#commands/build/build.ts";
import { devConfigSchema } from "#shared/config.ts";
import { sideEntrypointsOf } from "#shared/side-entries.ts";

import { bundleSideEntries } from "./bundle.ts";

const config = devConfigSchema.parse({});

function renderer(label: string) {
  return [
    "export function activate() {",
    "  return {",
    "    renderOutputItem(item: { id: string }, element: { text?: string }) {",
    `      element.text = "${label} " + item.id;`,
    "    }",
    "  };",
    "}",
    ""
  ].join("\n");
}

function preview(label: string) {
  return [
    'import "./math.css";',
    `Object(globalThis).log.push("run ${label}");`,
    "export function dispose() {",
    `  Object(globalThis).log.push("dispose ${label}");`,
    "}",
    ""
  ].join("\n");
}

const FIXTURE: Readonly<Record<string, string>> = {
  "package.json": JSON.stringify({
    name: "fixture",
    publisher: "test",
    version: "0.0.1",
    type: "module",
    contributes: {
      notebookRenderer: [{ entrypoint: "./out/renderers/chart.js" }],
      "markdown.previewScripts": ["./out/preview/math.js"],
      "markdown.previewStyles": ["./out/preview/math.css"]
    }
  }),
  "entrypoints/chart.renderer.ts": renderer("first"),
  "entrypoints/math.preview.ts": preview("first"),
  "entrypoints/math.css": ".math { color: red }\n",
  "entrypoints/lint.server.ts": 'import path from "node:path";\nconsole.log("server", path.basename("a/b"));\n',
  "entrypoints/hash.worker.ts": 'console.log("worker");\n'
};

const REMOVE_RETRIES = 5;

function fixture({ context, files = FIXTURE }: { context: TestContext; files?: typeof FIXTURE }) {
  const root = mkdtempSync(path.join(tmpdir(), "vscode-svelte-side-"));
  context.after(() =>
    // A bundle that failed may still be writing as the test ends, so removing retries
    rmSync(root, {
      recursive: true,
      force: true,
      maxRetries: REMOVE_RETRIES
    })
  );
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  return root;
}

function bundleForDev(root: string) {
  return bundleSideEntries({
    root,
    config,
    entries: sideEntrypointsOf(root),
    isDev: true
  });
}

test("build writes one file per entry, which runs where its kind does", async context => {
  const root = fixture({ context });
  const { side, warnings, host } = await buildExtension({
    root,
    config
  });
  assert.deepEqual([warnings, host.bundles], [[], []]);
  assert.deepEqual(
    side.map(({ file }) => path.relative(root, file).replaceAll("\\", "/")),
    ["out/preview/math.js", "out/renderers/chart.js", "out/servers/lint.cjs", "out/workers/hash.cjs"]
  );
  const server = spawnSync(process.execPath, [path.join(root, "out/servers/lint.cjs")], { encoding: "utf8" });
  assert.equal(server.stdout.trim(), "server b");
  assert.match(readFileSync(path.join(root, "out/preview/math.css"), "utf8"), /color/);
  const log: string[] = [];
  runInContext(readFileSync(path.join(root, "out/preview/math.js"), "utf8"), createContext({ log }));
  assert.deepEqual(log, ["run first"]);
  const module = await import(pathToFileURL(path.join(root, "out/renderers/chart.js")).href);
  assert.equal(typeof module.activate, "function");
  assert.equal(existsSync(path.join(root, "out/renderers/chart.impl.js")), false);
});

test("a bundle outside the extension host refuses vscode, and a renderer a stylesheet", async context => {
  for (const [file, content, reason] of [
    ["entrypoints/lint.server.ts", 'import * as vscode from "vscode";\nconsole.log(vscode);\n', /imports "vscode"/],
    ["entrypoints/chart.renderer.ts", `import "./math.css";\n${renderer("first")}`, /\?inline/]
  ] as const) {
    const root = fixture({
      context,
      files: {
        ...FIXTURE,
        [file]: content
      }
    });
    await assert.rejects(bundleForDev(root), reason);
  }
});

test("dev's renderer renders the shown outputs again with each new version", async context => {
  const root = fixture({ context });
  const { outputs, signals } = await bundleForDev(root);
  assert.ok(outputs.includes("out/renderers/chart.impl.js"));
  assert.deepEqual(signals.toSorted(), ["out/preview/math.version.js", "out/renderers/chart.version.json"]);

  const checks: (() => Promise<void>)[] = [];
  context.mock.method(globalThis, "setTimeout", (check: () => Promise<void>) => checks.push(check));
  context.mock.method(globalThis, "fetch", async (url: string) => {
    const file = new URL(url);
    file.search = "";
    return new Response(readFileSync(file));
  });
  const shell = await import(pathToFileURL(path.join(root, "out/renderers/chart.js")).href);
  const api = await shell.activate({});
  const element = {
    ownerDocument: {
      createElement: () => ({
        text: ""
      })
    },
    child: {
      text: ""
    },
    replaceChildren(child: { text: string }) {
      this.child = child;
    }
  };
  await api.renderOutputItem({ id: "one" }, element);
  assert.equal(element.child.text, "first one");

  writeFileSync(path.join(root, "entrypoints/chart.renderer.ts"), renderer("second"));
  await bundleForDev(root);
  await checks.shift()?.();
  assert.equal(element.child.text, "second one");
});

test("dev's preview script loads its new version and ends the old one first", async context => {
  const root = fixture({ context });
  await bundleForDev(root);
  class Script {
    src = "";
    nonce = "";
    addEventListener() {}
  }
  const appended: Script[] = [];
  const first = Object.assign(new Script(), {
    src: "https://file.test/out/preview/math.js",
    nonce: "n1"
  });
  const log: string[] = [];
  const preview1 = createContext({
    log,
    URL,
    console,
    HTMLScriptElement: Script,
    setTimeout: () => 0,
    document: {
      currentScript: first,
      createElement: () => new Script(),
      head: {
        append: (script: Script) => appended.push(script)
      },
      querySelectorAll: () => []
    }
  });
  function run(file: string) {
    runInContext(readFileSync(path.join(root, "out/preview", file), "utf8"), preview1);
  }
  run("math.js");
  run("math.version.js");
  assert.match(appended[0]?.src ?? "", /math\.version\.js\?t=/);
  assert.equal(appended.length, 1);

  writeFileSync(path.join(root, "entrypoints/math.preview.ts"), preview("second"));
  await bundleForDev(root);
  run("math.version.js");
  const next = appended[1];
  assert.match(next?.src ?? "", /math\.js\?v=\w+$/);
  assert.equal(next?.nonce, "n1");
  run("math.js");
  assert.deepEqual(log, ["run first", "dispose first", "run second"]);
});

test("a renderer and a preview take the files of a package from beside their bundle", async context => {
  const read = 'import { folder } from "words?folder";\n';
  const root = fixture({
    context,
    files: {
      ...FIXTURE,
      "node_modules/words/package.json": JSON.stringify({ name: "words" }),
      "node_modules/words/data/list.txt": "one",
      "entrypoints/chart.renderer.ts": `${read}export const activate = () => folder;\n`,
      "entrypoints/math.preview.ts": `${read}Object(globalThis).log.push(folder);\n`
    }
  });
  const { outputs } = await bundleSideEntries({
    root,
    config,
    entries: sideEntrypointsOf(root),
    isDev: false
  });
  assert.ok(outputs.includes("out/renderers/node_modules/words/data/list.txt"));
  const module = await import(pathToFileURL(path.join(root, "out/renderers/chart.js")).href);
  const folder = pathToFileURL(path.join(root, "out/renderers/node_modules/words/")).href;
  assert.equal(module.activate().toLowerCase(), folder.toLowerCase());
  const log: string[] = [];
  const document = {
    currentScript: {
      src: "https://host/out/preview/math.js?version=1"
    }
  };
  runInContext(
    readFileSync(path.join(root, "out/preview/math.js"), "utf8"),
    createContext({
      log,
      document,
      URL
    })
  );
  assert.deepEqual(log, ["https://host/out/preview/node_modules/words/"]);
});

test("dev builds an extending renderer with the shell that swaps it inside its parent", async context => {
  const root = fixture({
    context,
    files: {
      "package.json": JSON.stringify({
        name: "fixture",
        publisher: "test",
        version: "0.0.1",
        type: "module",
        contributes: {
          notebookRenderer: [
            {
              entrypoint: {
                extends: "vscode.markdown-it-renderer",
                path: "./out/renderers/chart.js"
              }
            }
          ]
        }
      }),
      "entrypoints/chart.renderer.ts": renderer("first")
    }
  });
  const { outputs } = await bundleForDev(root);
  assert.ok(outputs.includes("out/renderers/chart.impl.js"));
  assert.match(readFileSync(path.join(root, "out/renderers/chart.js"), "utf8"), /getRenderer/u);
});
