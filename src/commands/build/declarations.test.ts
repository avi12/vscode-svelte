import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { devConfigSchema } from "#shared/config.ts";

import { syncDeclarations } from "./declarations.ts";

test("an entrypoint that uses vscode while loading still declares its contributions", async context => {
  const root = mkdtempSync(path.join(tmpdir(), "declarations-"));
  context.after(() =>
    rmSync(root, {
      recursive: true,
      force: true
    })
  );
  mkdirSync(path.join(root, "entrypoints"));
  writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "sample" }));
  writeFileSync(
    path.join(root, "entrypoints/greet.ts"),
    [
      'import { ColorThemeKind, EventEmitter, ThemeIcon } from "vscode";',
      "const changed = new EventEmitter();",
      "class Icon extends ThemeIcon {}",
      "export default {",
      '  kind: "command",',
      '  command: "sample.greet",',
      '  title: "Greet",',
      "  light: ColorThemeKind.Light,",
      "  changed: changed.event,",
      "  Icon",
      "};",
      ""
    ].join("\n")
  );

  const { skipped } = await syncDeclarations({
    root,
    config: devConfigSchema.parse({})
  });

  assert.equal(skipped, undefined);
  const manifest = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  assert.deepEqual(manifest.contributes.commands, [
    {
      command: "sample.greet",
      title: "Greet"
    }
  ]);
});
