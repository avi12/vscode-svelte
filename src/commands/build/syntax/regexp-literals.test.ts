import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";

import { activateInNode, activateInWeb, buildFixture, extensionFixture } from "#testing/build/built-extension.ts";

import { newSyntaxOf } from "./regexp-literals.ts";

const ENTRYPOINT = [
  'import { inDependency } from "patterns";',
  "const unused = /(?i:nothing reads it)/;",
  "const isSame = (RegExp: string) => /(?i:a)\\/b/u.test(`A/${RegExp}`);",
  "export default {",
  '  kind: "extension",',
  "  activate() {",
  '    return [isSame("b"), "2026-12".match(inDependency)?.groups?.year, /[(?i:]+/.test("(")];',
  "  }",
  "};",
  ""
].join("\n");
/** A literal of either kind, as a minifier may write it too. */
const LITERAL = /\/\(\?(?:i:|<year>)/u;

async function built({ context, manifest }: { context: TestContext; manifest: Readonly<Record<string, unknown>> }) {
  const root = extensionFixture({
    context,
    manifest: {
      browser: undefined,
      ...manifest
    },
    files: {
      "node_modules/patterns/package.json": JSON.stringify({
        name: "patterns",
        main: "index.js"
      }),
      "node_modules/patterns/index.js": "exports.inDependency = /(?<year>\\d{4})-\\d\\d|\\d\\d-(?<year>\\d{4})/;\n",
      "entrypoints/main.ts": ENTRYPOINT,
      "entrypoints/lint.server.ts": "console.log(/(?i:a)/.test('A'));\n"
    }
  });
  const printed: string[] = [];
  context.mock.method(console, "warn", (text: unknown) => printed.push(String(text)));
  await buildFixture({ root });
  context.mock.restoreAll();
  return {
    root,
    bundle: readFileSync(path.join(root, "dist/extension.cjs"), "utf8"),
    server: readFileSync(path.join(root, "out/servers/lint.cjs"), "utf8"),
    printed: printed.join("\n")
  };
}

test("a pattern the oldest remote host cannot parse fails where it is used, and the build names it", async context => {
  const { root, bundle, server, printed } = await built({
    context,
    manifest: {
      engines: {
        vscode: "^1.105.0"
      }
    }
  });
  assert.ok(!LITERAL.test(bundle));
  assert.ok(!LITERAL.test(server));
  assert.ok(!bundle.includes("nothing reads it"));
  assert.match(printed, /entrypoints\/main\.ts: \/\(\?i:a\)\\\/b\/u has a flag for a part of it.*VS Code 1\.123\.0/u);
  assert.match(printed, /node_modules\/patterns\/index\.js: .* has one group name in several alternatives/u);
  assert.match(printed, /entrypoints\/lint\.server\.ts: /u);
  assert.deepEqual(await activateInNode({ root }), {
    value: [true, "2026", true],
    errors: []
  });
});

for (const [where, manifest] of [
  [
    "every remote host knows",
    {
      engines: {
        vscode: "^1.123.0"
      }
    }
  ],
  [
    "the desktop knows, for an extension that never runs elsewhere",
    {
      engines: {
        vscode: "^1.105.0"
      },
      extensionKind: ["ui"]
    }
  ]
] as const) {
  test(`a pattern stays as written where ${where}`, async context => {
    const { bundle, server, printed } = await built({
      context,
      manifest
    });
    assert.ok(LITERAL.test(bundle));
    assert.ok(LITERAL.test(server));
    assert.doesNotMatch(printed, /has a flag/u);
  });
}

test("a web bundle starts in an older Safari too, and the build names what fails there", async context => {
  const { root, printed } = await built({
    context,
    manifest: {
      browser: "dist/web/extension.cjs",
      engines: {
        vscode: "^1.123.0"
      }
    }
  });
  const web = readFileSync(path.join(root, "dist/web/extension.cjs"), "utf8");
  assert.doesNotMatch(web, /\/\(\?i:/u);
  // Every Safari that the bundle is compiled for has this one
  assert.match(web, /\/\(\?<year>/u);
  assert.match(
    printed,
    /entrypoints\/main\.ts: \/\(\?i:a\)\\\/b\/u has a flag for a part of it.*Safari knows from version 26/u
  );
  assert.doesNotMatch(printed, /one group name|remote window/u);
  assert.deepEqual(await activateInWeb(root), {
    value: [true, "2026", true],
    errors: []
  });
});

test("only a group that is one counts", () => {
  const known = [/(?:a)(?=b)(?!c)(?<=d)(?<!e)/u, /(?<one>a)(?<two>b)/u, /\(?i:a/u, /[(?i:]/u, /[\](?i:]/u];
  for (const { source, flags } of known) {
    assert.equal(
      newSyntaxOf({
        pattern: source,
        flags
      }),
      undefined,
      source
    );
  }

  const nested = {
    pattern: String.raw`[[a-z]--[\(]](?-i:a)`,
    flags: "v"
  };
  assert.match(newSyntaxOf(nested) ?? "", /a flag/u);
});
