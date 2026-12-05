import assert from "node:assert/strict";
import { test } from "node:test";

import { aliasesOf } from "./vite-config.ts";

function read(written: unknown) {
  return aliasesOf({
    file: "vite.config.ts",
    written
  });
}

test("takes the aliases, in their order, beside the Svelte plugin and the build's options", () => {
  const written = {
    plugins: [[{ name: "vite-plugin-svelte:config" }]],
    build: {
      target: "es2023"
    },
    resolve: {
      dedupe: ["svelte"],
      alias: {
        "@": "/a",
        lib: "/b"
      }
    }
  };
  assert.deepEqual(read(written), [
    ["@", "/a"],
    ["lib", "/b"]
  ]);
});

test("names what it cannot honour", () => {
  assert.throws(
    () =>
      read({
        define: {}
      }),
    /define/u
  );
  assert.throws(() => read({ plugins: [{ name: "other" }] }), /cannot run the plugin other/u);
});
