import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";

import { devSettingsOf, settingsWithPlugins } from "./vite-config.ts";

const ROOT = path.resolve("/extension");

function read(written: unknown) {
  return devSettingsOf({
    file: "vite.config.ts",
    root: ROOT,
    written
  });
}

test("takes the aliases, in their order and from the root, beside the Svelte plugin and the build's options", () => {
  const written = {
    plugins: [[{ name: "vite-plugin-svelte:config" }]],
    build: {
      target: "es2023"
    },
    resolve: {
      dedupe: ["svelte"],
      alias: {
        "@": "/a",
        lib: "./b"
      }
    }
  };
  assert.deepEqual(read(written).aliases, [
    ["@", path.resolve("/a")],
    ["lib", path.join(ROOT, "b")]
  ]);
  assert.deepEqual(
    read({
      resolve: {
        alias: [
          {
            find: "x",
            replacement: "/x"
          }
        ]
      }
    }).aliases,
    [["x", path.resolve("/x")]]
  );
});

test("a define's string is its expression, and any other value is written as JSON", () => {
  assert.deepEqual(
    read({
      define: {
        A_FLAG: "window.a",
        B_FLAG: 1,
        C_FLAG: {
          on: true
        },
        D_FLAG: undefined
      }
    }).defines,
    [
      ["A_FLAG", "window.a"],
      ["B_FLAG", "1"],
      ["C_FLAG", '{"on":true}'],
      ["D_FLAG", "undefined"]
    ]
  );
});

test("names what it cannot honour", () => {
  assert.throws(
    () =>
      read({
        server: {}
      }),
    /server/u
  );
  assert.throws(
    () =>
      read({
        resolve: {
          alias: [
            {
              find: /x/u,
              replacement: "/x"
            }
          ]
        }
      }),
    /alias/u
  );
  assert.throws(
    () =>
      read({
        css: {},
        resolve: {
          conditions: []
        }
      }),
    /^Error: vite\.config\.ts: .*cannot honour .*resolve\.conditions.*$/u
  );
  assert.throws(
    () =>
      read({
        css: {}
      }),
    /cannot honour css;/u
  );
});

test("a config may have plugins, which the Svelte plugin is not counted as", () => {
  const settings = devSettingsOf({
    file: "vite.config.ts",
    root: ROOT,
    written: {
      plugins: [{ name: "other" }]
    }
  });
  assert.equal(settings.hasPlugins, true);
  assert.equal(read({ plugins: [{ name: "vite-plugin-svelte:config" }] }).hasPlugins, false);
});

test("takes the aliases and defines a plugin's config adds, but not Vite's own", () => {
  const folder = path.resolve("added");
  const merged = settingsWithPlugins({
    settings: {
      aliases: [],
      defines: [["A", "1"]]
    },
    define: {
      B: 2
    },
    alias: [
      {
        find: "added",
        replacement: folder
      },
      {
        find: /^@vite/u,
        replacement: folder
      }
    ]
  });
  assert.deepEqual(merged.aliases, [["added", folder]]);
  assert.deepEqual(merged.defines, [
    ["A", "1"],
    ["B", "2"]
  ]);
});

test("only the pages' config may set what their transform runs it with", () => {
  const written = {
    css: {
      postcss: {}
    }
  };
  assert.throws(() => read(written), /cannot honour css/u);
  const pages = devSettingsOf({
    file: "vite.config.ts",
    root: process.cwd(),
    written,
    isPages: true
  });
  assert.equal(pages.hasPlugins, false);
});
