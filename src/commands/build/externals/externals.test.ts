import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { needsItsFiles } from "./detect.ts";
import { createShipment, SHIPPED_MARKER } from "./shipment.ts";

const CLI = fileURLToPath(new URL("../../../cli.ts", import.meta.url));
/** Where the fixture's packages really are, as in Bun's isolated layout. */
const STORE = "node_modules/.bun";
const WASM = "\0asm";

function manifest(fields: Record<string, unknown>) {
  return JSON.stringify({
    version: "1.0.0",
    ...fields
  });
}

/** Reads a file beside itself, which no bundle can hold. */
const READER = [
  'const { readFileSync } = require("node:fs");',
  'const path = require("node:path");',
  'exports.read = () => readFileSync(path.join(__dirname, "data.wasm")).length;',
  ""
].join("\n");

const FIXTURE: Readonly<Record<string, string>> = {
  "package.json": manifest({
    name: "fixture",
    publisher: "test",
    type: "module",
    main: "out/extension.cjs"
  }),
  "vscode-svelte.config.ts": 'export const config = { shippedDependencies: ["template"] };\n',
  // A wrapper of a prebuilt binary, whose own dependency is at another version than the extension's
  [`${STORE}/native/node_modules/native/package.json`]: manifest({
    name: "native",
    dependencies: {
      shared: "1"
    },
    optionalDependencies: {
      "native-here": "1",
      "native-elsewhere": "1"
    }
  }),
  [`${STORE}/native/node_modules/native/index.js`]:
    'exports.read = () => require("native-here") + require("shared");\n',
  [`${STORE}/native/node_modules/native-here/package.json`]: manifest({
    name: "native-here",
    os: [process.platform]
  }),
  [`${STORE}/native/node_modules/native-here/index.js`]: 'module.exports = "binary ";\n',
  [`${STORE}/native/node_modules/shared/package.json`]: manifest({ name: "shared" }),
  [`${STORE}/native/node_modules/shared/index.js`]: 'module.exports = "nested";\n',
  "node_modules/wasm/package.json": manifest({
    name: "wasm",
    type: "module",
    exports: "./index.js"
  }),
  "node_modules/wasm/index.js": [
    'import { readFileSync } from "node:fs";',
    'export const read = () => readFileSync(new URL("./data.wasm", import.meta.url)).length;',
    ""
  ].join("\n"),
  "node_modules/wasm/data.wasm": WASM,
  // Nothing tells that it reads a file of its own, so the configuration does
  "node_modules/template/package.json": manifest({ name: "template" }),
  "node_modules/template/index.js": READER.replace("data.wasm", "page.txt"),
  "node_modules/template/page.txt": "page",
  "node_modules/plain/package.json": manifest({ name: "plain" }),
  "node_modules/plain/index.js": 'exports.read = () => "plain";\n',
  "entrypoints/greet.ts": [
    'import { read as native } from "native";',
    'import { read as template } from "template";',
    'import { read as wasm } from "wasm";',
    'import { read as plain } from "plain";',
    'export default { kind: "extension", activate: () => [native(), template(), wasm(), plain()] };',
    ""
  ].join("\n"),
  "entrypoints/language.server.ts": 'import { read } from "wasm";\nconsole.log(`server ${read()}`);\n'
};

function writeFixture(root: string) {
  for (const [file, content] of Object.entries(FIXTURE)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  symlinkSync(path.join(root, STORE, "native/node_modules/native"), path.join(root, "node_modules/native"), "junction");
}

function temporaryFolder() {
  return mkdtempSync(path.join(tmpdir(), "vscode-svelte-externals-"));
}

function run({ args, cwd }: { args: string[]; cwd: string }) {
  const { status, stdout, stderr } = spawnSync(process.execPath, args, {
    cwd,
    encoding: "utf8"
  });
  assert.equal(status, 0, stderr);
  return stdout + stderr;
}

test("a build ships what its bundles cannot hold, and they run with nothing else around", () => {
  const root = temporaryFolder();
  const installed = temporaryFolder();
  try {
    writeFixture(root);
    const log = run({
      args: [CLI, "build"],
      cwd: root
    });
    assert.match(log, /--target/u);
    const modules = path.join(root, "out/node_modules");
    assert.ok(existsSync(path.join(modules, "native-here/index.js")));
    assert.ok(!existsSync(path.join(modules, "plain")), "a plain dependency stays in the bundle");

    // As a VSIX holds it: the output folder alone
    cpSync(path.join(root, "out"), path.join(installed, "out"), { recursive: true });
    const activate = [
      'const Module = require("node:module");',
      "const load = Module._load;",
      'Module._load = (id, ...rest) => (id === "vscode" ? { window: {} } : load(id, ...rest));',
      'require("./out/extension.cjs").activate({ subscriptions: [] }).then(found => console.log(JSON.stringify(found)));',
      'require("./out/servers/language.cjs");'
    ].join("\n");
    const output = run({
      args: ["--input-type=commonjs", "--eval", activate],
      cwd: installed
    });
    assert.match(output, new RegExp(`^server ${WASM.length}$`, "mu"), "the server read its file");
  } finally {
    for (const folder of [root, installed]) {
      rmSync(folder, {
        recursive: true,
        force: true
      });
    }
  }
});

test("detection and shipping: unchanged files stay, stale ones go, a foreign node_modules is left alone", async () => {
  const root = temporaryFolder();
  try {
    writeFixture(root);
    function folderOf(name: string) {
      return path.join(root, "node_modules", name);
    }

    assert.equal(await needsItsFiles(folderOf("wasm")), true);
    assert.equal(await needsItsFiles(folderOf("plain")), false);

    const out = path.join(root, "out");
    async function ship(names: string[]) {
      const shipment = createShipment({
        root,
        listed: []
      });
      const collect = shipment.collectorFor(out);
      for (const name of names) {
        collect({
          name,
          folder: folderOf(name)
        });
      }
      return shipment.write();
    }

    await ship(["wasm", "plain"]);
    const copy = path.join(out, "node_modules/wasm/data.wasm");
    // Same size and time of change: a second run does not write it again
    const { mtime } = statSync(copy);
    writeFileSync(copy, WASM.toUpperCase());
    utimesSync(copy, mtime, mtime);
    await ship(["wasm"]);
    assert.equal(readFileSync(copy, "utf8"), WASM.toUpperCase());
    assert.ok(!existsSync(path.join(out, "node_modules/plain/index.js")));

    await ship([]);
    assert.ok(!existsSync(path.join(out, "node_modules")));

    mkdirSync(path.join(out, "node_modules"));
    await assert.rejects(ship(["wasm"]), /no build wrote/u);
    await ship([]);
    assert.ok(existsSync(path.join(out, "node_modules")));
    assert.ok(!existsSync(path.join(out, "node_modules", SHIPPED_MARKER)));
  } finally {
    rmSync(root, {
      recursive: true,
      force: true
    });
  }
});
