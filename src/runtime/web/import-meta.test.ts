import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { importMetaInScript } from "#commands/build/syntax/import-meta.ts";
import { importHostVite } from "#shared/vite/own-vite.ts";

import { importMetaOf } from "./import-meta.ts";

test("a module of the web worker has its URL, and is told as by a build that it has no path", async context => {
  const root = mkdtempSync(path.join(tmpdir(), "vscode-svelte-import-meta-"));
  context.after(() =>
    rmSync(root, {
      recursive: true,
      force: true
    })
  );
  const vite = await importHostVite();
  const meta = importMetaOf("entry.js");
  assert.deepEqual(meta, { url: "file:///entry.js" });
  assert.equal(importMetaOf("C:/p/a.ts").url, "file:///C:/p/a.ts");
  assert.equal(importMetaOf("/p/a.ts").url, "file:///p/a.ts");

  for (const property of ["dirname", "filename", "resolve"]) {
    const entry = path.join(root, "entry.js");
    writeFileSync(entry, `console.log(import.meta.${property});\n`);
    const building = vite.build({
      root,
      configFile: false,
      logLevel: "silent",
      plugins: [
        importMetaInScript({
          vite,
          root,
          url: "document.baseURI"
        })
      ],
      build: {
        write: false,
        rolldownOptions: {
          input: entry
        }
      }
    });
    await assert.rejects(building, error => {
      const said = /entry\.js reads .*/u.exec(String(error))?.[0];
      assert.throws(() => Object(meta)[property], { message: said });
      return true;
    });
  }
});
