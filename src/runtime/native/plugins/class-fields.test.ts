// A class field is one of JavaScript on every path that takes types off, also under a `tsconfig.json` without a `target`
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { createContext, runInContext } from "node:vm";

import { withoutTypes } from "#commands/pages/transform/typescript.ts";
import { activateInNode, activateInWeb, buildFixture, extensionFixture } from "#testing/build/built-extension.ts";
import { builtPages } from "#testing/build/built-pages.ts";
import { workerScriptIn } from "#testing/build/worker-script.ts";

import { createPluginCompiler } from "./compiler.ts";

const PACKAGE_FOLDER = fileURLToPath(new URL("../../../..", import.meta.url));
/** What the compiled class has: a field with no value, and one that calls no setter. */
const FIELDS = [
  "class Base { set size(size: number) { throw new Error(`set ${size}`); } }",
  "class Held extends Base { name?: string; override size = 1; }",
  'export const fields = () => Object.keys(new Held()).join(" ");',
  ""
].join("\n");
const KEPT = "name size";
const NO_TARGET = JSON.stringify({
  compilerOptions: {
    strict: true
  }
});
/** As TypeScript has it for a project that asks for the fields it had before JavaScript did. */
const ASSIGNED = JSON.stringify({
  compilerOptions: {
    useDefineForClassFields: false
  }
});
const PLAIN = "class Held { name?: string; }\nObject.keys(new Held()).length;\n";

function folderWith({ context, tsconfig }: { context: TestContext; tsconfig: string }) {
  const folder = realpathSync.native(mkdtempSync(path.join(tmpdir(), "class-fields-")));
  context.after(() =>
    rmSync(folder, {
      recursive: true,
      force: true
    })
  );
  writeFileSync(path.join(folder, "tsconfig.json"), tsconfig);
  return folder.replaceAll("\\", "/");
}

test("a built extension defines class fields, in either extension host", async context => {
  const root = extensionFixture({
    context,
    files: {
      "tsconfig.json": NO_TARGET,
      "lib/fields.ts": FIELDS,
      "entrypoints/main.ts":
        'import { fields } from "../lib/fields.ts";\nexport default { kind: "extension", activate: () => fields() };\n'
    }
  });
  await buildFixture({ root });
  for (const run of [activateInNode({ root }), activateInWeb(root)]) {
    assert.deepEqual(await run, {
      value: KEPT,
      errors: []
    });
  }
});

/** What a page's script or a worker's answers. */
function answerOf(script: string) {
  const answers: string[] = [];
  runInContext(
    script,
    createContext({
      postMessage: (answer: string) => answers.push(answer)
    })
  );
  return answers;
}

test("a built page and its worker define them", async context => {
  const { read, names } = await builtPages({
    context,
    files: {
      "tsconfig.json": NO_TARGET,
      "lib/fields.ts": FIELDS,
      "entrypoints/panel/main.ts": 'import { fields } from "../../lib/fields.ts";\npostMessage(fields());\n',
      "entrypoints/starter/main.ts": 'new Worker(new URL("./job.ts", import.meta.url), { type: "module" });\n',
      "entrypoints/starter/job.ts": 'import { fields } from "../../lib/fields.ts";\npostMessage(fields());\n'
    }
  });
  assert.deepEqual(answerOf(read("panel.js")), [KEPT]);
  const worker = read(names.find(name => name.startsWith("job-")) ?? "");
  assert.deepEqual(answerOf(workerScriptIn(worker)), [KEPT]);
});

for (const [title, { tsconfig, count }] of Object.entries({
  "with no target": {
    tsconfig: NO_TARGET,
    count: 1
  },
  "that asks for the old ones": {
    tsconfig: ASSIGNED,
    count: 0
  }
})) {
  test(`dev follows a tsconfig ${title}, with the plugins of a Vite config and without`, async context => {
    const root = folderWith({
      context,
      tsconfig
    });
    const id = `${root}/held.ts`;
    const alone = withoutTypes({
      file: id,
      source: PLAIN,
      defines: {}
    });
    assert.equal(runInContext(alone ?? "", createContext()), count);

    for (const isPages of [false, true]) {
      const { compile, close } = await createPluginCompiler({
        root,
        packageFolder: PACKAGE_FOLDER,
        configFile: undefined,
        stubFolder: root,
        isPages
      });
      const { code, error } = await compile({
        id,
        source: PLAIN
      });
      await close();
      assert.equal(error, undefined);
      assert.equal(runInContext(code ?? "", createContext()), count);
    }
  });
}
