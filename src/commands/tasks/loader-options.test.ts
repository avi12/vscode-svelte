import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";

import { devConfigSchema } from "#shared/config.ts";
import { Binary, ensureServerBinary } from "#shared/native/native-binary.ts";
import { DEV_ORIGIN_GLOBAL, ENTRYPOINTS_FOLDER, HOST_SWAP_MESSAGE, PAGE_ENTRY } from "#shared/protocol.ts";
import { HOST_VITE_FOLDER } from "#shared/vite/own-vite.ts";

import { loaderFor } from "./loader-options.ts";

const DEFAULTS = devConfigSchema.parse({});

/** An extension folder whose manifest has `main`. */
function extension({ context, main = "./dist/extension.cjs" }: { context: TestContext; main?: string }) {
  const root = mkdtempSync(path.join(tmpdir(), "vscode-svelte-loader-"));
  context.after(() =>
    rmSync(root, {
      recursive: true,
      force: true
    })
  );
  writeFileSync(path.join(root, "package.json"), JSON.stringify({ main }));
  return root;
}

test("the loader runs the host modules from the extension folder", context => {
  const root = extension({ context });
  assert.deepEqual(
    loaderFor({
      root,
      config: DEFAULTS
    }),
    {
      main: "./dist/extension.cjs",
      options: {
        root,
        packageFolder: HOST_VITE_FOLDER,
        rootAlias: true,
        entrypointsFolder: ENTRYPOINTS_FOLDER,
        pageEntry: PAGE_ENTRY,
        swapMessage: HOST_SWAP_MESSAGE,
        originGlobal: DEV_ORIGIN_GLOBAL,
        origin: "http://localhost:5173",
        serverBinary: ensureServerBinary(),
        relayBinary: ensureServerBinary({ name: Binary.RELAY })
      }
    }
  );
});

test("a configured port reaches the loader", context => {
  const { options } = loaderFor({
    root: extension({ context }),
    config: devConfigSchema.parse({ port: 5000 })
  });
  assert.equal(options.origin, "http://localhost:5000");
});

test("a host Vite config is refused", context => {
  assert.throws(
    () =>
      loaderFor({
        root: extension({ context }),
        config: devConfigSchema.parse({ hostConfigFile: "vite.host.config.ts" })
      }),
    /hostConfigFile: dev runs the host modules on vscode-hot/u
  );
});

test("an entry that is not a .cjs file is rejected", context => {
  assert.throws(
    () =>
      loaderFor({
        root: extension({
          context,
          main: "./dist/extension.js"
        }),
        config: DEFAULTS
      }),
    /\.cjs/u
  );
});
