import assert from "node:assert/strict";
import { rmSync, symlinkSync } from "node:fs";
import { test } from "node:test";

import { activateInNode, activateInWeb, buildFixture, extensionFixture } from "#testing/build/built-extension.ts";
import { builtPages } from "#testing/build/built-pages.ts";

const SIDE_EFFECT_FREE = '"sideEffects": false';

test("a bare import of the project's own file keeps its effect, one of a dependency follows its flag", async context => {
  const root = extensionFixture({
    context,
    manifest: {
      sideEffects: false
    },
    files: {
      "lib/polyfill.ts": 'Reflect.set(globalThis, "fixtureOwn", "kept");\n',
      "lib/commented.js": '/* a polyfill */ import /* of our own */ "./later.js";\n',
      "lib/later.js": 'Reflect.set(globalThis, "fixtureCommented", "kept");\n',
      "node_modules/pure/package.json": `{ "name": "pure", "exports": "./index.js", "type": "module", ${SIDE_EFFECT_FREE} }`,
      "node_modules/pure/index.js": 'globalThis.fixtureDependency = "kept";\n',
      "entrypoints/main.ts": [
        'import "../lib/polyfill.ts";',
        'import "../lib/commented.js";',
        'import "pure";',
        "export default {",
        '  kind: "extension",',
        '  activate: () => ["fixtureOwn", "fixtureCommented", "fixtureDependency"].map(name => String(Reflect.get(globalThis, name)))',
        "};",
        ""
      ].join("\n")
    }
  });
  await buildFixture({ root });
  const expected = {
    value: ["kept", "kept", "undefined"],
    errors: []
  };
  assert.deepEqual(await activateInNode({ root }), expected);
  assert.deepEqual(await activateInWeb(root), expected);
});

test("so does one of an extension folder that is opened by a link", async context => {
  const folder = extensionFixture({
    context,
    manifest: {
      sideEffects: false,
      browser: undefined
    },
    files: {
      "lib/polyfill.ts": 'Reflect.set(globalThis, "fixtureLinked", "kept");\n',
      "entrypoints/main.ts": [
        'import "../lib/polyfill.ts";',
        'export default { kind: "extension", activate: () => Reflect.get(globalThis, "fixtureLinked") };',
        ""
      ].join("\n")
    }
  });
  const root = `${folder}-link`;
  symlinkSync(folder, root, "junction");
  context.after(() =>
    rmSync(root, {
      recursive: true,
      force: true
    })
  );
  await buildFixture({ root });
  assert.deepEqual(await activateInNode({ root }), {
    value: "kept",
    errors: []
  });
});

test("a page and a host run what they load by import(), though nothing reads its exports", async context => {
  const files = {
    "lib/values.ts": "export const one = 1;\n",
    // It hands over a function that uses what the module itself declares
    "lib/late.ts": 'import { one } from "./values.ts";\nglobalThis.fixtureLate(() => one);\nexport {};\n'
  };
  const root = extensionFixture({
    context,
    manifest: {
      sideEffects: false
    },
    files: {
      ...files,
      "entrypoints/main.ts": [
        "async function activate() {",
        "  let read = () => 0;",
        "  globalThis.fixtureLate = given => { read = given; };",
        '  await import("../lib/late.ts");',
        "  return read();",
        "}",
        'export default { kind: "extension", activate };',
        ""
      ].join("\n")
    }
  });
  await buildFixture({ root });
  for (const run of [activateInNode({ root }), activateInWeb(root)]) {
    assert.deepEqual(await run, {
      value: 1,
      errors: []
    });
  }

  const { names, read } = await builtPages({
    context,
    files: {
      ...files,
      "entrypoints/panel/main.ts": 'await import("../../lib/late.ts");\n'
    }
  });
  assert.match(names.map(read).join("\n"), /fixtureLate/u);
});
