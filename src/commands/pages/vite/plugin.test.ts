import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";

import { isConfigForVite } from "#commands/pages/needs-vite.ts";

import { patchedClient, remounting } from "./plugin.ts";

test("makes every reload of Vite's client a run of the entry, and a lost server a new connection", () => {
  const client = `await waitForSuccessfulPing(url.href);
    location.reload();
  const pageReload = () => location.reload();`;

  const patched = patchedClient(client);

  assert.doesNotMatch(patched, /location\.reload/u);
  assert.match(patched, /transport\.connect\(createHMRHandler\(handleMessage\)\)/u);
});

test("makes a module that mounts one that can run again, whatever it calls mount", () => {
  const code = remounting(`import { mount as show, tick } from "svelte";\nshow(App, {});`);

  assert.match(code ?? "", /import \{ tick \} from "svelte";/u);
  assert.match(code ?? "", /const \{ mount: show, dispose: __vscodeSvelteDispose \}/u);
  assert.match(code ?? "", /import\.meta\.hot\.accept\(\)/u);
  assert.equal(remounting(`import { tick } from "svelte";`), undefined);
});

test("takes Vite for a plugin or an option the pages' own server cannot honour", () => {
  function isForVite(written: unknown) {
    return isConfigForVite({
      file: "vite.config.ts",
      root: path.resolve("/extension"),
      written
    });
  }

  assert.equal(isForVite({ plugins: [{ name: "vite-plugin-svelte" }] }), false);
  assert.equal(isForVite({ plugins: [{ name: "@tailwindcss/vite:scan" }] }), true);
  assert.equal(
    isForVite({
      css: {
        modules: {}
      }
    }),
    true
  );
});
