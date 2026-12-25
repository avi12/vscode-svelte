import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { SourceMap } from "node:module";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";

import { bundleSideEntries } from "#commands/build/side/bundle.ts";
import { POLYFILLS, Realm } from "#es/polyfills.ts";
import { devConfigSchema } from "#shared/config.ts";
import { sideEntrypointsOf } from "#shared/side-entries.ts";
import { activateInNode, activateInWeb, buildFixture, extensionFixture } from "#testing/build/built-extension.ts";
import { EVERY_ANSWER, EVERY_API } from "#testing/es/every-api.ts";
import { removeNatives } from "#testing/es/natives.ts";

const NODE_BUNDLE = "dist/extension.cjs";
/** `activate` answers with `use`, an expression. */
function entrypoint({ use, before = "" }: { use: string; before?: string }) {
  return `${before}\nexport default {\n  kind: "extension",\n  activate() {\n    return ${use};\n  }\n};\n`;
}

/** What {@link build} makes an extension of. */
interface Built {
  context: TestContext;
  files: Readonly<Record<string, string>>;
  manifest?: Readonly<Record<string, unknown>>;
  config?: object;
}

/** Builds the extension; what it returns has what the build said and wrote. */
async function build({ context, files, manifest = {}, config = {} }: Built) {
  const root = extensionFixture({
    context,
    files,
    manifest: {
      browser: undefined,
      ...manifest
    }
  });
  const printed: string[] = [];
  const log = context.mock.method(console, "log", (text: unknown) => printed.push(String(text)));
  const { warnings } = await buildFixture({
    root,
    config
  });
  log.mock.restore();
  return {
    root,
    printed: printed.join("\n"),
    warnings,
    read: (file: string) => readFileSync(path.join(root, file), "utf8")
  };
}

test("a host's code uses every API of the catalog, and no global is made of what is large", async context => {
  const { root, printed, warnings, read } = await build({
    context,
    manifest: {
      browser: "dist/web/extension.cjs",
      capabilities: {
        virtualWorkspaces: true
      }
    },
    files: {
      "utils/every-api.js": EVERY_API,
      "entrypoints/main.ts": entrypoint({
        before: 'import { result } from "../utils/every-api.js";',
        use: "result"
      })
    }
  });
  assert.deepEqual(warnings, []);
  assert.equal(printed.split("\n").length, 1);
  assert.match(printed, /Temporal, [^()]+ \(VS Code before 1\.123\.0, every remote window so far\)/u);
  assert.match(printed, /Promise\.try, [^()]+ \(remote windows before 1\.123\.0, vscode\.dev outside Chromium\)/u);
  assert.match(printed, /Iterator\.zip, [^()]+ \(every VS Code so far\)/u);

  // What the language itself needs cannot be taken out
  const names = POLYFILLS.filter(({ realm }) => realm !== Realm.PAGE).flatMap(polyfill => polyfill.names);
  removeNatives([...names.filter(name => !name.includes("Symbol")), "Temporal", "Float16Array"]);
  assert.deepEqual(await activateInNode({ root }), {
    value: EVERY_ANSWER,
    errors: []
  });
  assert.deepEqual([typeof globalThis.Temporal, typeof globalThis.Float16Array], ["undefined", "undefined"]);
  // One copy of what is large, whichever of its names the code has
  assert.equal(read(NODE_BUNDLE).split("Cannot convert bigint").length, 2);
  assert.deepEqual(await activateInWeb(root), {
    value: EVERY_ANSWER,
    errors: []
  });
});

test("a bundle that needs nothing is what it is without polyfills, to the byte", async context => {
  const files = {
    "entrypoints/main.ts": entrypoint({ use: '["a", "b"].includes("a")' })
  };
  const [added, none] = [
    await build({
      context,
      files
    }),
    await build({
      context,
      files,
      config: {
        polyfills: false
      }
    })
  ];
  assert.equal(added.read(NODE_BUNDLE), none.read(NODE_BUNDLE));
  assert.deepEqual([added.printed, none.printed, added.warnings, none.warnings], ["", "", [], []]);
});

test("an extension that never runs in a remote window gets only what the desktop lacks", async context => {
  const { printed } = await build({
    context,
    manifest: {
      extensionKind: ["ui"]
    },
    files: {
      "entrypoints/main.ts": entrypoint({ use: "[Promise.try(() => 1), Math.sumPrecise([1, 2])]" })
    }
  });
  assert.equal(printed, "Polyfills added for what lacks them: Math.sumPrecise (VS Code before 1.123.0)");
});

test("`Temporal` brings no polyfill that only its own code names", async context => {
  const { printed, read } = await build({
    context,
    files: {
      "entrypoints/main.ts": entrypoint({ use: 'Temporal.PlainDate.from("2026-12-24").dayOfYear' })
    }
  });
  assert.equal(
    printed,
    "Polyfills added for what lacks them: Temporal (VS Code before 1.123.0, every remote window so far)"
  );
  assert.equal(read(NODE_BUNDLE).split("Cannot convert bigint").length, 2);
});

test("a module that awaits at its top level has them too, and so has a server", async context => {
  const { root, printed, read } = await build({
    context,
    files: {
      "utils/late.ts": 'export const late = await Promise.resolve([...Iterator.zip([[1], ["a"]])][0]);\n',
      "entrypoints/main.ts": entrypoint({
        before: 'import { late } from "../utils/late.ts";',
        use: "late"
      }),
      "entrypoints/lint.server.ts": 'console.log(RegExp.escape("a.b"));\n'
    }
  });
  assert.deepEqual(await activateInNode({ root }), {
    value: [1, "a"],
    errors: []
  });
  assert.match(
    printed,
    /Iterator\.zip.* \(every VS Code so far\); RegExp\.escape \(remote windows before 1\.123\.0\)/u
  );
  assert.match(read("out/servers/lint.cjs"), /Object\.hasOwn/u);
});

test("they are right where the project's own code has the names of globals", async context => {
  const { root } = await build({
    context,
    config: {
      vite: {
        host: "vite.host.ts"
      }
    },
    files: {
      "vite.host.ts": "export default { build: { minify: false } };\n",
      "utils/iterator.ts": "export class Iterator { value = [...new Map([[1, 2]]).keys()].length; }\n",
      "entrypoints/main.ts": entrypoint({
        before: 'import { Iterator } from "../utils/iterator.ts";\nvar WeakMap = globalThis.WeakMap;',
        use: 'new WeakMap().getOrInsert({}, new Iterator().value + RegExp.escape("a"))'
      })
    }
  });
  removeNatives(["WeakMap.prototype.getOrInsert", "RegExp.escape"]);
  assert.deepEqual(await activateInNode({ root }), {
    value: String.raw`1\x61`,
    errors: []
  });
});

test("an entrypoint that imports all of them leaves the others theirs", async context => {
  // What `vscode-svelte/es` is in an installed extension
  const everything = fileURLToPath(import.meta.resolve("#es/es.ts")).replaceAll("\\", "/");
  const { read } = await build({
    context,
    files: {
      "entrypoints/first.ts": entrypoint({
        before: 'const first = new Map().getOrInsert("a", 1);',
        use: "first"
      }),
      "entrypoints/second.ts": entrypoint({
        before: `import "${everything}";`,
        use: "2"
      })
    }
  });
  // Ahead of the bundle, and not only where the second one is loaded
  assert.match(read(NODE_BUNDLE).split("\n")[0] ?? "", /getOrInsert/u);
});

test("a server that `dev` bundles has them too", async context => {
  const root = extensionFixture({
    context,
    files: {
      "entrypoints/lint.server.ts": 'console.log(RegExp.escape("a.b"));\n'
    }
  });
  await bundleSideEntries({
    root,
    config: devConfigSchema.parse({}),
    entries: sideEntrypointsOf(root),
    isDev: true
  });
  const bundle = path.join(root, "out/servers/lint.cjs");
  const printed = execFileSync(process.execPath, ["-e", `delete RegExp.escape; require(${JSON.stringify(bundle)})`], {
    encoding: "utf8"
  });
  assert.equal(printed.trim(), String.raw`\x61\.b`);
});

test("without polyfills each use is a warning that names the file and the first version that has it", async context => {
  const { printed, warnings, read } = await build({
    context,
    config: {
      polyfills: false
    },
    files: {
      "entrypoints/main.ts": entrypoint({
        before: 'import { escaped } from "../utils/escaped.ts";',
        use: "[escaped, Temporal.Now, Iterator.zip([])]"
      }),
      "utils/escaped.ts": 'export const escaped = RegExp.escape("a");\n'
    }
  });
  assert.equal(printed, "");
  assert.doesNotMatch(read(NODE_BUNDLE), /PlainDate/u);
  assert.deepEqual(warnings.toSorted(), [
    "entrypoints/main.ts: `Iterator.zip` is missing in every VS Code so far, and `polyfills` is `false`",
    "entrypoints/main.ts: `Temporal` is missing in VS Code before 1.123.0 and every remote window so far, and `polyfills` is `false`",
    "utils/escaped.ts: `RegExp.escape` is missing in remote windows before 1.123.0, and `polyfills` is `false`: raise `engines.vscode` to ^1.123.0, or do without it"
  ]);
});

test("a disposal needs nothing that Node lacks, unless an iterator is disposed of", async context => {
  async function warningsOf(use: string) {
    const { warnings } = await build({
      context,
      config: {
        polyfills: false
      },
      files: {
        "utils/use.ts": use,
        "entrypoints/main.ts": entrypoint({
          before: 'import { use } from "../utils/use.ts";',
          use: "use()"
        })
      }
    });
    return warnings;
  }

  assert.deepEqual(
    await warningsOf("export function use() { using held = { [Symbol.dispose]() {} }; return typeof held; }\n"),
    []
  );
  assert.deepEqual(
    await warningsOf("export function use() { const keys = new Map([[1, 2]]).keys(); keys[Symbol.dispose](); }\n"),
    [
      "utils/use.ts: `Iterator.prototype[Symbol.dispose]` is missing in remote windows before 1.123.0, and `polyfills` is `false`: raise `engines.vscode` to ^1.123.0, or do without it"
    ]
  );
});

test("what no polyfill can bring is a warning, and what the polyfills themselves ask for is none", async context => {
  const { warnings } = await build({
    context,
    files: {
      "entrypoints/main.ts": entrypoint({
        use: '[new Intl.DurationFormat("en"), Temporal.Now.instant(), new Intl.Locale("en").getWeekInfo()]'
      })
    }
  });
  assert.deepEqual(warnings, [
    "entrypoints/main.ts: `Intl.DurationFormat` is missing in remote windows before 1.123.0, and no polyfill can bring it: raise `engines.vscode` to ^1.123.0, or do without it",
    "entrypoints/main.ts: `Intl.Locale.prototype.getWeekInfo` is missing in remote windows before 1.123.0, and no polyfill can bring it: raise `engines.vscode` to ^1.123.0, or do without it"
  ]);
});

test("a text that names an API is no use of it, and a member named by one is", async context => {
  const { warnings } = await build({
    context,
    files: {
      "entrypoints/main.ts": entrypoint({
        use: '[`Intl.DurationFormat, ${1} Intl.Locale getWeekInfo`, "see Intl.DurationFormat", table]'
      }).replace(/^/u, 'import { table } from "../utils/table.ts";\n'),
      "utils/table.ts": 'export const table = [Intl["DurationFormat"], "the DurationFormat"];\n'
    }
  });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0] ?? "", /^utils\/table\.ts: `Intl\.DurationFormat`/u);
});

for (const sourcemap of ["true", '"inline"', '"hidden"']) {
  test(`a source map of the kind ${sourcemap} still names the lines of the sources`, async context => {
    const { root, read } = await build({
      context,
      config: {
        vite: {
          host: "vite.host.ts"
        }
      },
      files: {
        "vite.host.ts": `export default { build: { sourcemap: ${sourcemap} } };\n`,
        "entrypoints/main.ts": entrypoint({ use: '[RegExp.escape("needle")]' })
      }
    });
    const code = read(NODE_BUNDLE);
    const inline = /base64,(?<map>\S+)\s*$/u.exec(code)?.groups?.["map"];
    assert.equal(existsSync(path.join(root, `${NODE_BUNDLE}.map`)), inline === undefined);
    const map = JSON.parse(
      inline === undefined ? read(`${NODE_BUNDLE}.map`) : Buffer.from(inline, "base64").toString()
    );
    const lines = code.split("\n");
    const line = lines.findIndex(text => text.includes("needle"));
    const entry = new SourceMap(map).findEntry(line, lines[line]?.indexOf("needle") ?? 0);
    assert.ok("originalSource" in entry);
    assert.match(entry.originalSource, /entrypoints\/main\.ts$/u);
    // As `entrypoint` writes it
    const useLine = 4;
    assert.equal(entry.originalLine, useLine);
  });
}
