import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { activateInNode, buildFixture, extensionFixture } from "#testing/build/built-extension.ts";

const CONFIG = {
  vite: {
    host: "vite.host.ts"
  }
};
const BUNDLE = "dist/extension.cjs";
const AWAITING = "await Promise.resolve(1);\n";

/** A module of an entrypoint whose class is known by its name. */
function files({ config, lib = "" }: { config: string; lib?: string }) {
  return {
    "vite.host.ts": config,
    "lib/registry.ts": `${lib}export class Registry {}\n`,
    "entrypoints/main.ts": [
      'import { Registry } from "../lib/registry.ts";',
      'export default { kind: "extension", activate: () => Registry.name };',
      ""
    ].join("\n")
  };
}

test("what a project's plugin logs as an error is printed, though the build goes through", async context => {
  const root = extensionFixture({
    context,
    manifest: {
      browser: undefined
    },
    files: files({
      config: [
        "let logger;",
        "export default { plugins: [{",
        '  name: "own",',
        "  configResolved(config) { ({ logger } = config); },",
        '  buildEnd() { logger.error("own error"); }',
        "}] };",
        ""
      ].join("\n")
    })
  });
  const printed = context.mock.method(console, "error", () => {});
  await buildFixture({
    root,
    config: CONFIG
  });
  assert.deepEqual(
    printed.mock.calls.map(call => call.arguments),
    [["own error"]]
  );
});

for (const [name, lib] of Object.entries({
  "a bundle": "",
  "a bundle with a top-level await": AWAITING
})) {
  test(`${name} is finished as the project's configuration says, once`, async context => {
    const root = extensionFixture({
      context,
      manifest: {
        browser: undefined
      },
      files: files({
        lib,
        config: [
          'import { appendFileSync, existsSync } from "node:fs";',
          `const file = import.meta.dirname + "/${BUNDLE}";`,
          "const output = {",
          "  keepNames: true,",
          '  postBanner: "/*! postBanner */",',
          '  postFooter: "/*! postFooter */"',
          "};",
          "export default {",
          "  build: { rolldownOptions: { output } },",
          "  plugins: [{",
          '    name: "own",',
          '    writeBundle() { appendFileSync(file, "/*! writeBundle */"); },',
          '    closeBundle() { if (existsSync(file)) { appendFileSync(file, "/*! closeBundle */"); } }',
          "  }]",
          "};",
          ""
        ].join("\n")
      })
    });
    await buildFixture({
      root,
      config: CONFIG
    });
    const code = readFileSync(path.join(root, BUNDLE), "utf8");
    assert.deepEqual(code.match(/\/\*! \w+ \*\//gu)?.toSorted(), [
      "/*! closeBundle */",
      "/*! postBanner */",
      "/*! postFooter */",
      "/*! writeBundle */"
    ]);
    assert.deepEqual(await activateInNode({ root }), {
      value: "Registry",
      errors: []
    });
  });
}

test("a bundle with a top-level await is minified as the project's configuration says", async context => {
  const root = extensionFixture({
    context,
    manifest: {
      browser: undefined
    },
    files: files({
      lib: AWAITING,
      config: "export default { build: { rolldownOptions: { output: { minify: { mangle: false } } } } };\n"
    })
  });
  await buildFixture({
    root,
    config: CONFIG
  });
  assert.equal((await activateInNode({ root })).value, "Registry");
});
