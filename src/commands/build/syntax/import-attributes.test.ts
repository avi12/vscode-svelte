import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { bundleSideEntries } from "#commands/build/side/bundle.ts";
import { devConfigSchema } from "#shared/config.ts";
import { sideEntrypointsOf } from "#shared/side-entries.ts";
import { activateInNode, activateInWeb, buildFixture, extensionFixture } from "#testing/build/built-extension.ts";

const NOTE = "hello text\n";
const TEXT_IMPORT = 'import note from "../data/note.txt" with { type: "text" };';

test("the host bundles and the declarations read files imported as text and JSON", async context => {
  const root = extensionFixture({
    context,
    files: {
      "data/note.txt": NOTE,
      "data/app.webmanifest": '{ "name": "app" }',
      // A dependency that ships as files beside the bundle for its addon; its data goes in the bundle all the same
      "node_modules/native-dep/package.json": JSON.stringify({
        name: "native-dep",
        version: "1.0.0"
      }),
      "node_modules/native-dep/addon.node": "",
      "node_modules/native-dep/words.json": '{ "word": "one" }',
      "entrypoints/main.ts": [
        TEXT_IMPORT,
        'import app from "../data/app.webmanifest" with { type: "json" };',
        'import words from "native-dep/words.json" with { type: "json" };',
        "export default {",
        '  kind: "command",',
        '  command: "fixture.show",',
        "  title: note.trim(),",
        "  execute() {}",
        "};",
        ""
      ].join("\n"),
      "entrypoints/other.ts": [
        TEXT_IMPORT,
        'import app from "../data/app.webmanifest" with { type: "json" };',
        'import words from "native-dep/words.json" with { type: "json" };',
        'export default { kind: "extension", activate: () => [note, app.name, words.word] };',
        ""
      ].join("\n")
    }
  });
  await buildFixture({ root });

  const { contributes } = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(contributes.commands[0].title, "hello text");
  const expected = {
    value: [NOTE, "app", "one"],
    errors: []
  };
  assert.deepEqual(await activateInNode({ root }), expected);
  assert.deepEqual(await activateInWeb(root), expected);
});

test("a side entry holds the text it imports, and dev builds it anew when the file changes", async context => {
  const root = extensionFixture({
    context,
    files: {
      "data/note.txt": NOTE,
      "entrypoints/lint.server.ts": `${TEXT_IMPORT}\nconsole.log(note);\n`,
      "entrypoints/math.preview.ts": `${TEXT_IMPORT}\nconsole.log(note);\n`
    }
  });
  mkdirSync(path.join(root, "out"));
  const { inputs } = await bundleSideEntries({
    root,
    config: devConfigSchema.parse({}),
    entries: sideEntrypointsOf(root),
    isDev: true
  });
  assert.ok(inputs.includes(path.join(root, "data", "note.txt")), inputs.join("\n"));
  for (const file of ["out/servers/lint.cjs", "out/preview/math.js"]) {
    assert.match(readFileSync(path.join(root, file), "utf8"), /hello text\\n/u);
  }
});
