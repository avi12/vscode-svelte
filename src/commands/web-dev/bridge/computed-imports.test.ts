import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { createComputedImports } from "#commands/web-dev/bridge/computed-imports.ts";
import { importHostVite } from "#shared/vite/own-vite.ts";

test("a computed specifier resolves as in a build, to a file of the project alone", async context => {
  const root = realpathSync.native(mkdtempSync(path.join(tmpdir(), "vscode-svelte-computed-")));
  context.after(() =>
    rmSync(root, {
      recursive: true,
      force: true
    })
  );
  function write(file: string) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), file.endsWith(".json") ? "{}" : "");
  }
  write("package.json");
  write("lib/words/en.ts");
  write("node_modules/package/index.js");
  writeFileSync(path.join(root, "tsconfig.json"), '{ "compilerOptions": { "paths": { "~/*": ["./lib/*"] } } }');

  const resolve = createComputedImports({
    vite: await importHostVite(),
    options: () => ({
      root,
      packageFolder: root,
      entrypointsFolder: "entrypoints",
      pageEntry: "main.ts",
      rootAlias: true,
      aliases: [["$words", path.join(root, "lib/words")]],
      swapMessage: "",
      originGlobal: "",
      origin: "",
      serverBinary: ""
    })
  });
  const folder = root.replaceAll("\\", "/");
  function resolved(specifier: string) {
    return resolve({
      specifier,
      importer: `${folder}/lib/entry.ts`
    });
  }

  const words = `${folder}/lib/words/en.ts`;
  assert.equal(await resolved("./words/en.ts"), words);
  assert.equal(await resolved("./words/en.ts?text"), `${words}?text`);
  assert.equal(await resolved("~/words/en.ts"), words);
  assert.equal(await resolved("@/lib/words/en.ts"), words);
  assert.equal(await resolved("$words/en.ts"), words);
  assert.equal(await resolved("package"), undefined);
  assert.equal(await resolved("fs"), undefined);

  assert.equal(await resolved("./words/fr.ts"), undefined);
  write("lib/words/fr.ts");
  assert.equal(await resolved("./words/fr.ts"), `${folder}/lib/words/fr.ts`);
});
