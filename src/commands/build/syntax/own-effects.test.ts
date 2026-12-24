import assert from "node:assert/strict";
import { rmSync, symlinkSync } from "node:fs";
import { test } from "node:test";

import { activateInNode, activateInWeb, buildFixture, extensionFixture } from "#testing/build/built-extension.ts";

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
