import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";

import { openPromise } from "yauzl";
import { ZipFile } from "yazl";
import * as z from "zod";

import { buildExtension } from "#commands/build/build.ts";
import { addPlugins } from "#commands/publish/plugins.ts";
import { devConfigSchema } from "#shared/config.ts";
import { sideEntrypointsOf } from "#shared/side-entries.ts";

import { bundleSideEntries } from "./bundle.ts";

const config = devConfigSchema.parse({});
const ENTRY = "node_modules/hints/index.js";
/** How long a swap may take, over the shell's settling. */
const SWAP_PATIENCE = 5000;
const POLL = 50;

function plugin(label: string) {
  const from = pathToFileURL(path.resolve(import.meta.dirname, "../../../entrypoint/typescript-plugin.ts"));
  return [
    `import { defineTypeScriptPlugin } from ${JSON.stringify(from.href.replace("file:///", ""))};`,
    "export default defineTypeScriptPlugin({",
    '  languages: ["svelte"],',
    `  create: () => ({ getProgram: () => "${label}" })`,
    "});",
    ""
  ].join("\n");
}

function fixture(context: TestContext) {
  const root = mkdtempSync(path.join(tmpdir(), "vscode-svelte-tsplugin-"));
  context.after(() =>
    rmSync(root, {
      recursive: true,
      force: true
    })
  );
  mkdirSync(path.join(root, "entrypoints"));
  writeFileSync(
    path.join(root, "package.json"),
    JSON.stringify({
      name: "fixture",
      publisher: "test",
      version: "0.0.1",
      type: "module"
    })
  );
  writeFileSync(path.join(root, "entrypoints", "hints.tsplugin.ts"), plugin("first"));
  return root;
}

const projectInfo = {
  languageService: {
    getProgram: () => "base",
    dispose: () => "base"
  },
  project: {
    refreshDiagnostics() {},
    isClosed: () => false
  }
};

/** What tsserver does with the plugin's folder: the factory, then a service for a project. */
function load(root: string) {
  const factory: unknown = createRequire(path.join(root, "package.json"))(path.join(root, ENTRY));
  assert.ok(typeof factory === "function");
  const module = Object(
    factory({
      typescript: {}
    })
  );
  const service = Object(module.create(projectInfo));
  return (method: string) => service[method]();
}

async function bundleForDev(root: string) {
  return bundleSideEntries({
    root,
    config,
    entries: sideEntrypointsOf(root),
    isDev: true
  });
}

test("a build writes the factory, the contribution and a package that holds both", async context => {
  const root = fixture(context);
  await buildExtension({
    root,
    config
  });

  assert.equal(load(root)("getProgram"), "first");
  const { contributes } = z
    .object({ contributes: z.looseObject({}) })
    .parse(JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")));
  assert.deepEqual(contributes["typescriptServerPlugins"], [
    {
      name: "hints",
      languages: ["svelte"]
    }
  ]);

  const vsix = path.join(root, "fixture.vsix");
  const empty = new ZipFile();
  empty.addBuffer(Buffer.from("{}"), "extension/package.json");
  empty.end();
  writeFileSync(vsix, Buffer.concat(await Array.fromAsync(empty.outputStream, chunk => Buffer.from(chunk))));
  await addPlugins({
    vsix,
    entries: [path.join(root, ENTRY)]
  });
  const names = [];
  for await (const entry of (await openPromise(vsix, { lazyEntries: true })).eachEntry()) {
    names.push(entry.fileName);
  }

  assert.deepEqual(names, [
    "extension/package.json",
    "extension/node_modules/hints/index.js",
    "extension/node_modules/hints/package.json"
  ]);
});

test("dev's entry takes a new implementation in the service it already gave", async context => {
  const root = fixture(context);
  await bundleForDev(root);
  const call = load(root);
  assert.equal(call("getProgram"), "first");

  writeFileSync(path.join(root, "entrypoints", "hints.tsplugin.ts"), plugin("second"));
  await bundleForDev(root);

  const end = Date.now() + SWAP_PATIENCE;
  while (call("getProgram") !== "second" && Date.now() < end) {
    await delay(POLL);
  }

  assert.equal(call("getProgram"), "second");
  assert.equal(call("dispose"), "base");
});

test("a dependency of the plugin's name is not overwritten", async context => {
  const root = fixture(context);
  mkdirSync(path.join(root, "node_modules", "hints"), { recursive: true });
  writeFileSync(path.join(root, "node_modules", "hints", "package.json"), "{}");

  await assert.rejects(bundleForDev(root), /no build wrote/);
});
