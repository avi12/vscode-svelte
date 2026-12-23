import assert from "node:assert/strict";
import { test } from "node:test";

import { builtPages } from "#testing/build/built-pages.ts";

const MAIN = "entrypoints/panel/main.ts";
const VITE_CONFIG = [
  'import { svelte } from "@sveltejs/vite-plugin-svelte";',
  "export default { plugins: [svelte()] };",
  ""
].join("\n");
const SVELTE_CONFIG = "export default { compilerOptions: { experimental: { async: true } } };\n";
const COMPONENT_MAIN = [
  'import { mount } from "svelte";',
  'import Panel from "./Panel.svelte";',
  "mount(Panel, { target: document.body });",
  ""
].join("\n");

test("svelte.config.js beside package.json compiles the built pages, as it does in dev", async context => {
  const { read } = await builtPages({
    context,
    files: {
      "vite.config.ts": VITE_CONFIG,
      "svelte.config.js": SVELTE_CONFIG,
      [MAIN]: COMPONENT_MAIN,
      "entrypoints/panel/Panel.svelte": [
        '<script lang="ts">',
        '  import { Checkbox } from "vscode-svelte/components";',
        '  import note from "./note.md" with { type: "text" };',
        "  function size() {",
        "    using open = { [Symbol.dispose]() {} };",
        "    return Object.keys(open).length;",
        "  }",
        "</script>",
        '<Checkbox role="switch">{await Promise.resolve("awaited")} {note} {size()}</Checkbox>',
        ""
      ].join("\n"),
      "entrypoints/panel/note.md": "# from a note"
    }
  });
  const script = read("panel.js");
  assert.ok(script.includes("awaited"));
  assert.ok(script.includes("# from a note"));
  // Lowered for the oldest engine, which has no `using`
  assert.equal(script.search(/\busing \w+\s*=/u), -1);
  // The switch's thumb moves the other way in a page that reads from right to left
  assert.match(read("panel.css"), /:dir\(rtl\)/u);
});

test("a svelte.config.js that dev would not read stops the build", async context => {
  await assert.rejects(
    builtPages({
      context,
      files: {
        "vite.config.ts": VITE_CONFIG,
        "entrypoints/svelte.config.js": SVELTE_CONFIG,
        [MAIN]: ""
      }
    }),
    /^Error: entrypoints\/svelte\.config\.js is not read: move it beside package\.json/u
  );
});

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
