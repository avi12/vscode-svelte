import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { activateInNode, activateInWeb, buildFixture, extensionFixture } from "#testing/build/built-extension.ts";

/** A regular expression that a rewrite as `new RegExp()` breaks, and `using`, whose place decides what it is made of. */
const ENTRYPOINT = [
  "const log: string[] = [];",
  'using held = { [Symbol.dispose]: () => log.push("disposed") };',
  'const pick = (RegExp: number) => /[\\p{L}--[a-c]]/v.test("d") && RegExp === 1;',
  "export default {",
  '  kind: "extension",',
  "  activate() {",
  '    { using inner = { [Symbol.dispose]: () => log.push("inner") }; }',
  "    return [pick(1), ...log];",
  "  }",
  "};",
  ""
].join("\n");

const EXPECTED = {
  value: [true, "disposed", "inner"],
  errors: []
};

for (const [format, main] of [
  ["CommonJS", "dist/extension.cjs"],
  ["an ES module", "dist/extension.mjs"]
] as const) {
  test(`the bundles keep what the oldest engine runs, and lower \`using\`, with ${format}`, async context => {
    const root = extensionFixture({
      context,
      files: {
        "entrypoints/main.ts": ENTRYPOINT
      },
      manifest: {
        main
      }
    });
    await buildFixture({ root });
    assert.deepEqual(
      await activateInNode({
        root,
        file: main
      }),
      EXPECTED
    );
    assert.deepEqual(await activateInWeb(root), EXPECTED);
    for (const file of [main, "dist/web/extension.cjs"]) {
      assert.doesNotMatch(
        readFileSync(path.join(root, file), "utf8"),
        /using \w+\s*=/u,
        "remote hosts have no `using`"
      );
    }
  });
}

test("the project's own Vite config names the target of both bundles", async context => {
  const root = extensionFixture({
    context,
    files: {
      "vite.host.config.ts": 'export default { build: { target: "es2020" } };\n',
      "entrypoints/main.ts": [
        "class Own { static made = 1; }",
        'export default { kind: "extension", activate: () => Own.made };',
        ""
      ].join("\n")
    }
  });
  await buildFixture({
    root,
    config: {
      vite: {
        host: "vite.host.config.ts"
      }
    }
  });
  for (const file of ["dist/extension.cjs", "dist/web/extension.cjs"]) {
    assert.doesNotMatch(readFileSync(path.join(root, file), "utf8"), /static made/u, file);
  }
});
