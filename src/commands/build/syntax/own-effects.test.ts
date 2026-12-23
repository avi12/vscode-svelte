import assert from "node:assert/strict";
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
      "node_modules/pure/package.json": `{ "name": "pure", "exports": "./index.js", "type": "module", ${SIDE_EFFECT_FREE} }`,
      "node_modules/pure/index.js": 'globalThis.fixtureDependency = "kept";\n',
      "entrypoints/main.ts": [
        'import "../lib/polyfill.ts";',
        'import "pure";',
        "export default {",
        '  kind: "extension",',
        '  activate: () => ["fixtureOwn", "fixtureDependency"].map(name => String(Reflect.get(globalThis, name)))',
        "};",
        ""
      ].join("\n")
    }
  });
  await buildFixture({ root });
  const expected = {
    value: ["kept", "undefined"],
    errors: []
  };
  assert.deepEqual(await activateInNode({ root }), expected);
  assert.deepEqual(await activateInWeb(root), expected);
});
