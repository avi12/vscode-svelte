import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { devConfigSchema } from "#shared/config.ts";

import { pagesCommand } from "./command.ts";
import { VITE_PAGES_COMMAND } from "./protocol.ts";

test("serves pages with Vite for an import or a PostCSS config only it compiles", async context => {
  const root = mkdtempSync(path.join(tmpdir(), "pages-command-"));
  context.after(() =>
    rmSync(root, {
      recursive: true,
      force: true
    })
  );
  mkdirSync(path.join(root, "entrypoints", "panel"), { recursive: true });
  writeFileSync(path.join(root, "entrypoints", "panel", "main.ts"), "");
  writeFileSync(path.join(root, "package.json"), "{}");
  const config = devConfigSchema.parse({});

  const imported = await pagesCommand({
    root,
    config,
    hasViteImports: true
  });
  writeFileSync(path.join(root, "postcss.config.js"), "export default {};");
  const configured = await pagesCommand({
    root,
    config
  });

  assert.deepEqual(imported?.arguments.slice(1), [VITE_PAGES_COMMAND, root]);
  assert.deepEqual(configured, imported);
});
