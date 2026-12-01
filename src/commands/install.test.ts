import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";

import { devConfigSchema } from "#shared/config.ts";
import { HOST_VITE_FOLDER } from "#shared/own-vite.ts";
import {
  DEV_ORIGIN_GLOBAL,
  ENTRYPOINTS_FOLDER,
  HOST_SWAP_MESSAGE,
  PAGE_ENTRY,
  PAGE_RELOAD_MARKER,
  RUNTIME_FOLDER
} from "#shared/protocol.ts";

import { installLoader } from "./install.ts";

const RUNTIME_SOURCE = new URL("../runtime/", import.meta.url);
const ENTRY_PREFIX = `module.exports = require("./${RUNTIME_FOLDER}/loader.cjs").createLoader(`;
const ENTRY_SUFFIX = ");\n";
const DEFAULTS = devConfigSchema.parse({});
const MANIFEST = {
  publisher: "Me",
  name: "sample",
  version: "1.0.0",
  main: "./dist/extension.cjs"
};

interface FixtureOptions {
  context: TestContext;
  /** The extension's manifest, in the extension folder and in its installed copy. */
  manifest?: Record<string, unknown>;
}

function fixture({ context, manifest = MANIFEST }: FixtureOptions) {
  const folder = mkdtempSync(path.join(tmpdir(), "vscode-svelte-"));
  context.after(() =>
    rmSync(folder, {
      recursive: true,
      force: true
    })
  );
  const root = path.join(folder, "project");
  const extensionsDir = path.join(folder, "extensions");
  const installed = path.join(extensionsDir, "me.sample-1.0.0");
  mkdirSync(root);
  mkdirSync(path.join(installed, "dist"), { recursive: true });
  for (const target of [root, installed]) {
    writeFileSync(path.join(target, "package.json"), JSON.stringify(manifest));
  }
  return {
    root,
    extensionsDir,
    installed
  };
}

/** The options the installed entry passes to the loader. */
function entryOptions(installed: string) {
  const entry = readFileSync(path.join(installed, "dist/extension.cjs"), "utf8");
  assert.ok(entry.startsWith(ENTRY_PREFIX) && entry.endsWith(ENTRY_SUFFIX), entry);
  const options: unknown = JSON.parse(entry.slice(ENTRY_PREFIX.length, -ENTRY_SUFFIX.length));
  return options;
}

test("the runtime is copied beside the entry, which runs the host modules from the extension folder", context => {
  const { root, extensionsDir, installed } = fixture({ context });
  const result = installLoader({
    root,
    extensionsDir,
    config: DEFAULTS
  });
  assert.deepEqual(result, {
    folder: installed,
    entry: path.join(installed, "dist/extension.cjs"),
    watchedThemes: 0,
    isManifestChanged: false,
    isLoaderChanged: true
  });
  const modules = readdirSync(RUNTIME_SOURCE, {
    recursive: true,
    encoding: "utf8"
  }).filter(name => name.endsWith(".cjs"));
  assert.ok(modules.some(name => path.dirname(name) === "live"));
  for (const name of modules) {
    assert.equal(
      readFileSync(path.join(installed, "dist", RUNTIME_FOLDER, name), "utf8"),
      readFileSync(new URL(name.replaceAll(path.sep, "/"), RUNTIME_SOURCE), "utf8")
    );
  }
  assert.deepEqual(entryOptions(installed), {
    root,
    viteFolder: HOST_VITE_FOLDER,
    rootAlias: true,
    entrypointsFolder: ENTRYPOINTS_FOLDER,
    pageEntry: PAGE_ENTRY,
    configFile: false,
    swapMessage: HOST_SWAP_MESSAGE,
    reloadMarker: PAGE_RELOAD_MARKER,
    originGlobal: DEV_ORIGIN_GLOBAL,
    origin: "http://localhost:5173"
  });
});

test("a configured host config and port reach the loader", context => {
  const { root, extensionsDir, installed } = fixture({ context });
  installLoader({
    root,
    extensionsDir,
    config: devConfigSchema.parse({
      hostConfigFile: "vite.host.config.ts",
      port: 5000
    })
  });
  assert.deepEqual(entryOptions(installed), {
    root,
    viteFolder: HOST_VITE_FOLDER,
    rootAlias: true,
    entrypointsFolder: ENTRYPOINTS_FOLDER,
    pageEntry: PAGE_ENTRY,
    configFile: path.join(root, "vite.host.config.ts"),
    swapMessage: HOST_SWAP_MESSAGE,
    reloadMarker: PAGE_RELOAD_MARKER,
    originGlobal: DEV_ORIGIN_GLOBAL,
    origin: "http://localhost:5000"
  });
});

// Relative, since VS Code appends the path to the installed folder's URI, even an absolute one
test("the installed themes point at their source files and are watched", context => {
  const { root, extensionsDir, installed } = fixture({
    context,
    manifest: {
      ...MANIFEST,
      contributes: {
        themes: [
          {
            label: "Night",
            uiTheme: "vs-dark",
            path: "./themes/night.json"
          }
        ],
        iconThemes: [
          {
            id: "icons",
            path: "./themes/icons.json"
          }
        ],
        commands: [{ command: "sample.run" }]
      }
    }
  });
  const list = path.join(extensionsDir, "extensions.json");
  writeFileSync(list, "[]");
  utimesSync(list, new Date(0), new Date(0));
  const { watchedThemes } = installLoader({
    root,
    extensionsDir,
    config: DEFAULTS
  });
  assert.equal(watchedThemes, 2);
  // VS Code reads the changed manifest on the next reload instead of its cached copy
  assert.ok(statSync(list).mtimeMs > 0);
  const manifest: unknown = JSON.parse(readFileSync(path.join(installed, "package.json"), "utf8"));
  assert.deepEqual(manifest, {
    ...MANIFEST,
    contributes: {
      themes: [
        {
          label: "Night",
          uiTheme: "vs-dark",
          path: "../../project/themes/night.json",
          _watch: true
        }
      ],
      iconThemes: [
        {
          id: "icons",
          path: "../../project/themes/icons.json",
          _watch: true
        }
      ],
      commands: [{ command: "sample.run" }]
    }
  });
});

test("a repeated install reports only what differs from the one before", context => {
  const { root, extensionsDir, installed } = fixture({ context });
  function install() {
    return installLoader({
      root,
      extensionsDir,
      config: DEFAULTS
    });
  }
  install();
  const repeated = install();
  assert.deepEqual([repeated.isManifestChanged, repeated.isLoaderChanged], [false, false]);

  const manifest = {
    ...MANIFEST,
    contributes: {
      snippets: [{ path: "./snippets.json" }]
    }
  };
  writeFileSync(path.join(root, "package.json"), JSON.stringify(manifest));
  writeFileSync(path.join(root, "snippets.json"), "{}");
  assert.equal(install().isManifestChanged, true);
  assert.equal(readFileSync(path.join(installed, "snippets.json"), "utf8"), "{}");

  writeFileSync(path.join(root, "snippets.json"), '{ "a": {} }');
  assert.equal(install().isManifestChanged, true);
  // Neither a dependency nor a new version asks VS Code to reload
  writeFileSync(
    path.join(root, "package.json"),
    JSON.stringify({
      ...manifest,
      version: "9.0.0",
      dependencies: {
        vite: "8"
      }
    })
  );
  assert.equal(install().isManifestChanged, false);
});

test("a runtime file left by an earlier install is removed", context => {
  const { root, extensionsDir, installed } = fixture({ context });
  const stale = path.join(installed, "dist", RUNTIME_FOLDER, "stale.cjs");
  mkdirSync(path.dirname(stale));
  writeFileSync(stale, "");
  installLoader({
    root,
    extensionsDir,
    config: DEFAULTS
  });
  assert.equal(existsSync(stale), false);
});

test("an extension that is not installed is reported", context => {
  const { root } = fixture({ context });
  assert.throws(
    () =>
      installLoader({
        root,
        extensionsDir: path.join(root, "none"),
        config: DEFAULTS
      }),
    /Install the packaged extension once first/
  );
});

test("an entry that is not a .cjs file is rejected", context => {
  const { root, extensionsDir } = fixture({
    context,
    manifest: {
      ...MANIFEST,
      main: "./dist/extension.js"
    }
  });
  assert.throws(
    () =>
      installLoader({
        root,
        extensionsDir,
        config: DEFAULTS
      }),
    /\.cjs/
  );
});
