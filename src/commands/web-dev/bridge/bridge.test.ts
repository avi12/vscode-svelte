import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { compileFunction } from "node:vm";

import { loadConfig } from "#commands/load-config.ts";
import { loaderFor } from "#commands/tasks/loader-options.ts";
import { startBridge } from "#commands/web-dev/bridge/bridge.ts";
import { EVERY_ANSWER, EVERY_API } from "#testing/es/every-api.ts";

const MODULES = fileURLToPath(new URL("../../../../node_modules", import.meta.url));
const PATIENCE_MILLISECONDS = 30_000;

function greetingModule(greeting: string) {
  return `import * as z from "zod/mini";
export const greeting: string = z.string().parse("${greeting}");
`;
}

/** What the extension's code told the fake `vscode`. */
function fakeVscode() {
  const said: string[] = [];
  const logged: string[] = [];
  const disposable = { dispose() {} };
  class Disposable {
    dispose: () => unknown;
    constructor(dispose: () => unknown) {
      this.dispose = dispose;
    }
  }
  class EventEmitter {
    event = () => disposable;
    fire() {}
    dispose() {}
  }
  const vscode = {
    Disposable,
    EventEmitter,
    window: {
      createOutputChannel: () => ({
        info: (message: string) => logged.push(message),
        dispose() {}
      }),
      showInformationMessage: (message: string) => said.push(message),
      registerWebviewViewProvider: () => disposable,
      registerCustomEditorProvider: () => disposable
    },
    commands: {
      registerCommand: () => disposable
    }
  };
  return {
    vscode,
    said,
    logged
  };
}

async function eventually({ isMet, what }: { isMet: () => boolean; what: () => string }) {
  const deadline = Date.now() + PATIENCE_MILLISECONDS;
  while (!isMet()) {
    assert.ok(Date.now() < deadline, what());
    await delay(100);
  }
}

test("the web loader runs the entrypoints from the bridge and swaps an edit", async context => {
  const root = mkdtempSync(path.join(tmpdir(), "vscode-svelte-bridge-"));
  const files = {
    "package.json": JSON.stringify({
      name: "fixture",
      publisher: "test",
      version: "0.0.1",
      type: "module",
      main: "out/extension.cjs",
      browser: "out/web.cjs"
    }),
    "entrypoints/hello.ts": [
      'import * as vscode from "vscode";',
      'import { greeting } from "../utils/greeting.ts";',
      'export default { kind: "extension", activate() { vscode.window.showInformationMessage(greeting); } };',
      ""
    ].join("\n"),
    "entrypoints/words.ts": [
      'import * as vscode from "vscode";',
      'import mark from "../words/mark.data" with { type: "json" };',
      'const language: string = ["e", "n"].join("");',
      'export default { kind: "extension", async activate() {',
      "  const { word } = await import(`../words/${language}.ts`);",
      '  const { default: text } = await import(`@/words/${language}.txt`, { with: { type: "text" } });',
      "  vscode.window.showInformationMessage(`${word} ${text}${mark}`); } };",
      ""
    ].join("\n"),
    "entrypoints/apis.ts": [
      'import * as vscode from "vscode";',
      'import { result } from "../utils/every-api.js";',
      'export default { kind: "extension", activate() { vscode.window.showInformationMessage(result); } };',
      ""
    ].join("\n"),
    "utils/every-api.js": EVERY_API,
    "words/en.ts": 'export const word: string = "one";\n',
    "words/en.txt": "word",
    "words/mark.data": '"."',
    "tsconfig.json": '{ "compilerOptions": { "paths": { "@/*": ["./*"] } } }',
    "utils/greeting.ts": greetingModule("first")
  };
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  symlinkSync(MODULES, path.join(root, "node_modules"), "junction");
  const config = await loadConfig(root);
  const { options } = await loaderFor({
    root,
    config
  });
  const bridge = await startBridge({
    options,
    staged: {
      folder: root,
      extensionsDir: root
    }
  });
  const { vscode, said, logged } = fakeVscode();
  const module: { exports: Record<string, unknown> } = {
    exports: {}
  };
  compileFunction(readFileSync(path.join(root, "out/web.cjs"), "utf8"), ["module", "exports", "require"])(
    module,
    module.exports,
    () => vscode
  );
  const { activate, deactivate } = module.exports;
  assert.ok(typeof activate === "function" && typeof deactivate === "function");
  context.after(async () => {
    await deactivate();
    await bridge.close();
    // The junction goes first, so nothing is removed through it
    rmSync(path.join(root, "node_modules"));
    rmSync(root, {
      recursive: true,
      force: true
    });
  });

  await activate({
    subscriptions: [],
    workspaceState: {
      get: () => undefined,
      async update() {}
    }
  });
  assert.deepEqual(said.toSorted(), [EVERY_ANSWER, "first", "one word."], logged.join("\n"));

  function logs() {
    return logged.join("\n");
  }
  writeFileSync(path.join(root, "utils/greeting.ts"), greetingModule("second"));
  await eventually({
    isMet: () => said.includes("second"),
    what: logs
  });

  // The module a computed specifier named swaps as any other
  writeFileSync(path.join(root, "words/en.ts"), 'export const word: string = "two";\n');
  await eventually({
    isMet: () => said.includes("two word."),
    what: logs
  });

  // Changing an entrypoint's host target starts or stops it in the running worker
  function entrypoint(target: string) {
    return path.join(root, `entrypoints/side.${target}.ts`);
  }
  writeFileSync(
    entrypoint("node"),
    [
      'import * as vscode from "vscode";',
      'export default { kind: "extension",',
      '  activate() { vscode.window.showInformationMessage("side on"); },',
      '  deactivate() { vscode.window.showInformationMessage("side off"); } };',
      ""
    ].join(String.fromCharCode(10))
  );
  writeFileSync(path.join(root, "utils/greeting.ts"), greetingModule("third"));
  await eventually({
    isMet: () => said.includes("third"),
    what: logs
  });
  assert.ok(!said.includes("side on"), "a desktop-only entrypoint ran on the web");
  renameSync(entrypoint("node"), entrypoint("web"));
  await eventually({
    isMet: () => said.includes("side on"),
    what: logs
  });
  renameSync(entrypoint("web"), entrypoint("node"));
  await eventually({
    isMet: () => said.includes("side off"),
    what: logs
  });

  // A Node builtin keeps the running version and is named
  writeFileSync(path.join(root, "utils/greeting.ts"), 'export { sep as greeting } from "node:fs";\n');
  await eventually({
    isMet: () => logs().includes("node:fs, which the web extension host"),
    what: logs
  });
});
