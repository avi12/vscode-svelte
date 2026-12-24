import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { devConfigSchema } from "#shared/config.ts";
import { sideEntrypointsOf } from "#shared/side-entries.ts";
import { extensionFixture } from "#testing/build/built-extension.ts";

import { bundleSideEntries } from "./bundle.ts";

const NAMING = [
  'const page: string = new URL("../lib/page.html", import.meta.url).href;',
  'const missing: string = new URL("https://example.com/other.html", import.meta.url).href;',
  "console.log(page, missing);",
  ""
].join("\n");

for (const isWeb of [false, true]) {
  test(`the files that a module names by its own URL are inputs (web: ${isWeb})`, async context => {
    const root = extensionFixture({
      context,
      files: {
        "lib/page.html": "<p>page</p>\n",
        "lib/data.json": "{}\n",
        "entrypoints/lint.server.ts": NAMING + (isWeb ? "" : 'console.log(import.meta.resolve("../lib/data.json"));\n'),
        "entrypoints/math.preview.ts": NAMING
      }
    });
    mkdirSync(path.join(root, "out"));
    const { inputs } = await bundleSideEntries({
      root,
      config: devConfigSchema.parse({}),
      entries: sideEntrypointsOf(root),
      isDev: true,
      isWeb
    });
    const expected = isWeb ? ["page.html"] : ["data.json", "page.html"];
    assert.deepEqual(
      inputs.filter(file => file.startsWith(path.join(root, "lib"))).toSorted(),
      expected.map(name => path.join(root, "lib", name))
    );
  });
}
