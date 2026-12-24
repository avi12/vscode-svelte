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

test("the loader runs the host modules from the extension folder", async context => {
  const root = extension({ context });
  assert.deepEqual(
    await loaderFor({
      root,
      config: DEFAULTS
    }),
    {
      main: "./dist/extension.cjs",
      options: {
        root,
        packageFolder: HOST_VITE_FOLDER,
        rootAlias: true,
        polyfills: true,
        maxOperationMinutes: 30,
        aliases: [],
        defines: [],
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

test("`polyfills: false` reaches the loader", async context => {
  const { options } = await loaderFor({
    root: extension({ context }),
    config: devConfigSchema.parse({ polyfills: false })
  });
  assert.equal(options.polyfills, false);
});

test("a configured port reaches the loader", async context => {
  const { options } = await loaderFor({
    root: extension({ context }),
    config: devConfigSchema.parse({
      dev: {
        server: {
          port: 5000
        }
      }
    })
  });
  assert.equal(options.origin, "http://localhost:5000");
});

test("a host Vite config gives its aliases and defines as plain data, and the config itself once it has plugins", async context => {
  const root = extension({ context });
  const file = path.join(root, "vite.host.mjs");
  writeFileSync(
    file,
    'export default { resolve: { alias: [{ find: "#lib", replacement: "./lib" }] }, ' +
      'define: { __NAME__: JSON.stringify("host"), __COUNT__: 2 } };\n'
  );
  const config = devConfigSchema.parse({
    vite: {
      host: "vite.host.mjs"
    }
  });
  const { options } = await loaderFor({
    root,
    config
  });
  assert.deepEqual(options.aliases, [["#lib", path.join(root, "lib")]]);
  assert.deepEqual(options.defines, [
    ["__NAME__", '"host"'],
    ["__COUNT__", "2"]
  ]);
  writeFileSync(file, 'export default { plugins: [{ name: "other" }] };\n');
  assert.equal(options.pluginConfig, undefined);
  const withPlugin = path.join(root, "vite.plugin.mjs");
  writeFileSync(withPlugin, 'export default { plugins: [{ name: "other" }] };\n');
  const { options: plugged } = await loaderFor({
    root,
    config: devConfigSchema.parse({
      vite: {
        host: "vite.plugin.mjs"
      }
    })
  });
  assert.equal(plugged.pluginConfig, withPlugin);
});

test("an entry that is not a .cjs file is rejected", async context => {
  await assert.rejects(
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
