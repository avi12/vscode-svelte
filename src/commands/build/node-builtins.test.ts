import assert from "node:assert/strict";
import { test } from "node:test";

import { activateInWeb, buildFixture, extensionFixture } from "#testing/build/built-extension.ts";

test("a web bundle answers the builtins of a worker without a warning, an installed package first", async context => {
  const root = extensionFixture({
    context,
    files: {
      "node_modules/events/package.json": '{ "name": "events", "main": "./events.js" }',
      "node_modules/events/events.js": 'exports.origin = "installed";\n',
      "entrypoints/main.ts": [
        'import * as installed from "events";',
        'import { EventEmitter } from "node:events";',
        'import path from "path";',
        "export default {",
        '  kind: "extension",',
        '  activate: () => [Reflect.get(installed, "origin"), typeof EventEmitter, path.join("a", "b")]',
        "};",
        ""
      ].join("\n")
    }
  });
  const warned = context.mock.method(console, "warn");
  await buildFixture({ root });
  assert.deepEqual(
    warned.mock.calls.map(call => call.arguments),
    []
  );
  assert.deepEqual(await activateInWeb(root), {
    value: ["installed", "function", "a/b"],
    errors: []
  });
});

test("any other builtin stops a web bundle and names the module", async context => {
  const root = extensionFixture({
    context,
    files: {
      "entrypoints/main.ts":
        'import os from "node:os";\nexport default { kind: "extension", activate: () => os.EOL };\n'
    }
  });
  await assert.rejects(buildFixture({ root }), /entrypoints\/main\.ts imports the Node builtin "node:os"/u);
});
