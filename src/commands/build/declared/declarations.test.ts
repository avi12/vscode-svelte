import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { devConfigSchema } from "#shared/config.ts";
import { descriptorOf, removeNatives } from "#testing/es/natives.ts";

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

test("an entrypoint declares with JavaScript that the engine of the build lacks", async context => {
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
      'const [[command, title]] = Iterator.zip([["sample.greet"], [Temporal.PlainDate.from("2026-12-24").toString()]]);',
      'export default { kind: "command", command, title };',
      ""
    ].join("\n")
  );
  removeNatives(["Iterator.zip", "Temporal"].filter(name => descriptorOf(name) !== undefined));
  const { skipped } = await syncDeclarations({
    root,
    // Off for the bundles, whose engines are not this one
    config: devConfigSchema.parse({ polyfills: false })
  });

  assert.equal(skipped, undefined);
  const manifest = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  assert.deepEqual(manifest.contributes.commands, [
    {
      command: "sample.greet",
      title: "2026-12-24"
    }
  ]);
});
