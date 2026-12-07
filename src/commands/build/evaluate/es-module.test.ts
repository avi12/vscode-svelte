import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { loaderEntryOf } from "#shared/manifest/manifest.ts";

const CLI = fileURLToPath(new URL("../../../cli.ts", import.meta.url));
const VITE = fileURLToPath(new URL("../../../../node_modules/vite", import.meta.url));

/** An ES module extension: top-level awaits, `vscode` imported both ways and required by a CommonJS dependency. */
const FIXTURE: Readonly<Record<string, string>> = {
  "node_modules/legacy/package.json": JSON.stringify({
    name: "legacy",
    main: "index.js"
  }),
  "node_modules/legacy/index.js": 'exports.read = () => [require("vscode").marker, __dirname.endsWith("dist")];\n',
  // Ships beside the bundle, so the declarations' evaluation imports it from where it is installed
  "node_modules/binary/package.json": JSON.stringify({
    name: "binary",
    main: "index.js"
  }),
  "node_modules/binary/index.js": 'module.exports = "beside";\n',
  "node_modules/binary/code.wasm": "",
  "shared.ts": 'export const shared = await Promise.resolve("shared");\n',
  "entrypoints/slow.ts": [
    'import * as vscode from "vscode";',
    'import legacy from "legacy";',
    'import binary from "binary";',
    'import { shared } from "@/shared.ts";',
    "await new Promise(resolve => setTimeout(resolve, 20));",
    "export default {",
    '  kind: "extension",',
    "  activate: () => ({ slow: [shared, binary, vscode.marker, ...legacy.read()] })",
    "};",
    ""
  ].join("\n"),
  "entrypoints/fast.ts": [
    'import vscode from "vscode";',
    'import { shared } from "@/shared.ts";',
    'export default { kind: "extension", activate: () => ({ fast: [shared, vscode.marker] }) };',
    ""
  ].join("\n")
};

/** Imports the bundle as the extension host does, with a `vscode` for `import` and `require`, and prints its API. */
const RUN = `
import Module, { registerHooks } from "node:module";
const api = { marker: "live" };
globalThis.api = api;
registerHooks({
  resolve: (specifier, context, next) =>
    specifier === "vscode" && !context.conditions.includes("require")
      ? { url: "stub:vscode", shortCircuit: true }
      : next(specifier, context),
  load: (url, context, next) =>
    url === "stub:vscode"
      ? { format: "module", source: "export default globalThis.api; export const marker = globalThis.api.marker;", shortCircuit: true }
      : next(url, context)
});
const load = Module._load;
Module._load = (request, ...rest) => (request === "vscode" ? api : load(request, ...rest));
const extension = await import(process.argv[1]);
process.stdout.write(JSON.stringify(await extension.activate({ subscriptions: [] })));
`;

/** What {@link buildWith} writes. */
interface Build {
  context: { after(run: () => void): void };
  main: string;
  /** Files over the fixture's. */
  files?: Readonly<Record<string, string>>;
}

/** Writes the fixture with `main`, builds it and answers the build's outcome. */
function buildWith({ context, main, files = {} }: Build) {
  const root = mkdtempSync(path.join(tmpdir(), "vscode-svelte-esm-"));
  context.after(() =>
    rmSync(root, {
      recursive: true,
      force: true
    })
  );
  const manifest = JSON.stringify({
    name: "fixture",
    publisher: "test",
    version: "0.0.1",
    main
  });
  for (const [file, content] of Object.entries({
    ...FIXTURE,
    ...files,
    "package.json": manifest
  })) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  symlinkSync(VITE, path.join(root, "node_modules/vite"), "junction");
  const built = spawnSync(process.execPath, [CLI, "build"], {
    cwd: root,
    encoding: "utf8"
  });
  return {
    root,
    built
  };
}

test("build writes an ES module for an .mjs main, whose top-level awaits and vscode imports work", context => {
  const { root, built } = buildWith({
    context,
    main: "dist/extension.mjs"
  });
  assert.equal(built.status, 0, built.stderr);
  const bundle = path.join(root, "dist/extension.mjs");
  assert.match(readFileSync(bundle, "utf8"), /from\s*"vscode"/u);
  const ran = spawnSync(process.execPath, ["--input-type=module", "--eval", RUN, pathToFileURL(bundle).href], {
    encoding: "utf8"
  });
  assert.deepEqual(JSON.parse(ran.stdout || JSON.stringify(ran.stderr)), {
    fast: ["shared", "live"],
    slow: ["shared", "beside", "live", "live", true]
  });
});

test("build refuses a top-level await in a CommonJS main", context => {
  const { built } = buildWith({
    context,
    main: "dist/extension.cjs"
  });
  assert.notEqual(built.status, 0);
  assert.match(built.stderr, /await/u);
});

test("build reads the declarations of a CommonJS main that imports a dependency shipped beside it", context => {
  const { built } = buildWith({
    context,
    main: "dist/extension.cjs",
    files: {
      "shared.ts": 'export const shared = "shared";\n',
      "entrypoints/slow.ts":
        'import binary from "binary";\nexport default { kind: "extension", activate: () => binary };\n'
    }
  });
  assert.equal(built.status, 0, built.stderr);
  assert.doesNotMatch(`${built.stdout}${built.stderr}`, /keeps its declarations/u);
});

test("dev installs one loader entry for main in either format, so switching it changes nothing installed", () => {
  assert.equal(loaderEntryOf("./out/extension.mjs"), "./out/extension.cjs");
  assert.equal(loaderEntryOf("./out/extension.cjs"), "./out/extension.cjs");
});
