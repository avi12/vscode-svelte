import assert from "node:assert/strict";
import { test } from "node:test";

import { builtPages } from "#testing/build/built-pages.ts";

const MAIN = "entrypoints/panel/main.ts";

test("a small file a page loads ships, as the page's policy refuses a data: URL", async context => {
  const { names, read } = await builtPages({
    context,
    files: {
      [MAIN]: [
        'import address from "./queried.txt?url";',
        'fetch(address); fetch(new URL("./constructed.txt", import.meta.url));',
        ""
      ].join("\n"),
      "entrypoints/panel/queried.txt": "queried",
      "entrypoints/panel/constructed.txt": "constructed"
    }
  });
  assert.doesNotMatch(read("panel.js"), /data:text/u);
  for (const start of ["queried", "constructed"]) {
    assert.equal(read(names.find(name => name.startsWith(`${start}-`)) ?? ""), start);
  }
});

test("a project's own import for its effect stays, whatever its sideEffects says", async context => {
  const { read } = await builtPages({
    context,
    files: {
      [MAIN]: 'import "@/polyfill.ts";\nimport { used } from "./parts.ts";\nconsole.log(used);\n',
      "polyfill.ts": 'globalThis.polyfilled = "own";\n',
      "entrypoints/panel/parts.ts": 'export { used } from "./used.ts";\nexport { unused } from "./unused.ts";\n',
      "entrypoints/panel/used.ts": 'export const used = "used";\n',
      "entrypoints/panel/unused.ts": 'globalThis.shaken = 1;\nexport const unused = "unused";\n'
    }
  });
  const script = read("panel.js");
  assert.match(script, /polyfilled/u);
  assert.doesNotMatch(script, /shaken/u);
});

test("the pages' own Vite config wins over what the framework sets", async context => {
  const { names, read } = await builtPages({
    context,
    files: {
      "vite.config.ts": "export default { build: { target: 'es2015', assetsInlineLimit: 4096 } };\n",
      [MAIN]: 'import address from "./small.txt?url";\nconsole.log(address, globalThis.name ?? 1);\n',
      "entrypoints/panel/small.txt": "small"
    }
  });
  const script = read("panel.js");
  assert.match(script, /data:text\/plain/u);
  assert.doesNotMatch(script, /\?\?/u);
  assert.deepEqual(names, ["panel.js"]);
});
