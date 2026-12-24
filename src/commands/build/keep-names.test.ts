import assert from "node:assert/strict";
import { test } from "node:test";
import { createContext, runInContext } from "node:vm";

import { activateInNode, activateInWeb, buildFixture, extensionFixture } from "#testing/build/built-extension.ts";
import { builtPages } from "#testing/build/built-pages.ts";
import { workerScriptIn } from "#testing/build/worker-script.ts";

/** Classes and functions that are asked for their names, two of them of the same one. */
const NAMED = {
  "lib/failure.ts": [
    "export class Failure extends Error { constructor() { super(); this.name = new.target.name; } }",
    "export const Expression = class Inner { who = Inner.name; };",
    "export function declared() {}",
    ""
  ].join("\n"),
  "lib/other.ts": "export class Failure {}\n",
  "lib/names.ts": [
    'import { declared, Expression, Failure } from "./failure.ts";',
    'import { Failure as Other } from "./other.ts";',
    "export const names = () =>",
    '  [new Failure().name, Other.name, new Expression().who, declared.name].join(" ");',
    ""
  ].join("\n")
};
const NAMES = "Failure Failure Inner declared";
const ENTRYPOINT = [
  'import { names } from "../lib/names.ts";',
  'export default { kind: "extension", activate: () => names() };',
  ""
].join("\n");
const OWN_CONFIG = {
  vite: {
    host: "vite.host.ts"
  }
};

for (const [title, first] of Object.entries({
  "a minified bundle": "",
  "one with a top-level await": "await Promise.resolve();\n"
})) {
  test(`${title} keeps the names of classes and functions, in either extension host`, async context => {
    const root = extensionFixture({
      context,
      files: {
        ...NAMED,
        "entrypoints/main.ts": first + ENTRYPOINT
      }
    });
    await buildFixture({ root });
    for (const run of [activateInNode({ root }), activateInWeb(root)]) {
      assert.deepEqual(await run, {
        value: NAMES,
        errors: []
      });
    }
  });
}

test("a project may give the names up", async context => {
  const root = extensionFixture({
    context,
    manifest: {
      browser: undefined
    },
    files: {
      ...NAMED,
      "vite.host.ts": "export default { build: { rollupOptions: { output: { keepNames: false } } } };\n",
      "entrypoints/main.ts": ENTRYPOINT
    }
  });
  await buildFixture({
    root,
    config: OWN_CONFIG
  });
  assert.notEqual((await activateInNode({ root })).value, NAMES);
});

/** The title that a page's script gives, or what a worker's posts. */
function answerOf(script: string) {
  const document = {
    title: ""
  };
  runInContext(
    script,
    createContext({
      document,
      postMessage(answer: string) {
        document.title = answer;
      }
    })
  );
  return document.title;
}

test("a page and a page's worker keep the names", async context => {
  const { read, names } = await builtPages({
    context,
    files: {
      ...NAMED,
      "entrypoints/panel/main.ts": 'import { names } from "../../lib/names.ts";\ndocument.title = names();\n',
      "entrypoints/starter/main.ts": 'new Worker(new URL("./job.ts", import.meta.url), { type: "module" });\n',
      "entrypoints/starter/job.ts": 'import { names } from "../../lib/names.ts";\npostMessage(names());\n'
    }
  });
  assert.equal(answerOf(read("panel.js")), NAMES);
  assert.equal(answerOf(workerScriptIn(read(names.find(name => name.startsWith("job-")) ?? ""))), NAMES);
});
