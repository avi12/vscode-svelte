import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

import { webPlatformWarnings } from "./web-warnings.ts";

const CLI = fileURLToPath(new URL("../../cli.ts", import.meta.url));
/** This repository's Vite, which the fixture uses as its own. */
const VITE = fileURLToPath(new URL("../../../node_modules/vite", import.meta.url));
const NATIVE_MARKER = "native-only-marker-7f3a";

test("the web bundle runs in a realm without Node and never holds a .node.ts dependency", async context => {
  const root = mkdtempSync(path.join(tmpdir(), "vscode-svelte-web-smoke-"));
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
      browser: "dist/web/extension.cjs"
    }),
    "node_modules/native-dep/package.json": JSON.stringify({
      name: "native-dep",
      type: "module",
      exports: "./index.js"
    }),
    "node_modules/native-dep/index.js": `export const marker = "${NATIVE_MARKER}";\n`,
    "entrypoints/shared.ts": [
      'import * as vscode from "vscode";',
      "export default {",
      '  kind: "extension",',
      '  activate() { vscode.window.showInformationMessage("web ok"); return { web: true }; }',
      "};",
      ""
    ].join("\n"),
    "entrypoints/native.node.ts": [
      'import { marker } from "native-dep";',
      'export default { kind: "extension", activate() { console.log(marker); } };',
      ""
    ].join("\n")
  };
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  mkdirSync(path.join(root, "node_modules"), { recursive: true });
  symlinkSync(VITE, path.join(root, "node_modules/vite"), "junction");

  const { status, stderr } = spawnSync(process.execPath, ["--no-warnings", CLI, "build"], {
    cwd: root,
    encoding: "utf8"
  });
  assert.equal(status, 0, stderr);

  const web = readFileSync(path.join(root, "dist/web/extension.cjs"), "utf8");
  assert.ok(!web.includes(NATIVE_MARKER), "the web bundle holds the .node.ts dependency");
  assert.ok(readFileSync(path.join(root, "dist/extension.cjs"), "utf8").includes(NATIVE_MARKER));

  // A realm of its own: no `process`, no Node builtins, `vscode` the only module there is
  const shown: unknown[] = [];
  const required: string[] = [];
  const module: { exports: Record<string, unknown> } = {
    exports: {}
  };
  runInNewContext(web, {
    module,
    exports: module.exports,
    require(id: string) {
      required.push(id);
      const window = {
        showInformationMessage: (message: unknown) => shown.push(message)
      };
      return { window };
    }
  });
  const activate = module.exports["activate"];
  assert.ok(typeof activate === "function");
  await activate({ subscriptions: [] });
  assert.deepEqual(required, ["vscode"]);
  assert.deepEqual(shown, ["web ok"]);
});

test("a browser entry beside platform-specific packages warns, naming them", () => {
  const shipped = [
    {
      folder: "x",
      names: ["sharp"],
      isPlatformSpecific: true
    },
    {
      folder: "y",
      names: ["zod"],
      isPlatformSpecific: false
    }
  ];
  const [warning] = webPlatformWarnings({
    hasWebBundle: true,
    shipped
  });
  assert.match(warning ?? "", /platform-specific packages \(sharp\)/);
  assert.deepEqual(
    webPlatformWarnings({
      hasWebBundle: false,
      shipped
    }),
    []
  );
  assert.deepEqual(
    webPlatformWarnings({
      hasWebBundle: true,
      shipped: shipped.filter(({ isPlatformSpecific }) => !isPlatformSpecific)
    }),
    []
  );
});
