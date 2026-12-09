import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const TASK = fileURLToPath(new URL("./dev-task.ts", import.meta.url));
const MANIFEST = JSON.stringify({
  name: "fixture",
  publisher: "test",
  version: "0.0.1",
  type: "module",
  main: "dist/extension.cjs"
});

/** A command whose title comes through a module that only re-exports, from a JSON file. */
const FIXTURE: Readonly<Record<string, string>> = {
  "package.json": MANIFEST,
  "entrypoints/hello.ts": [
    'import { title } from "../shared/index.ts";',
    'export default { kind: "command", command: "fixture.hello", title, run() {} };',
    ""
  ].join("\n"),
  "shared/index.ts": 'export { title } from "./title.ts";\n',
  "shared/title.ts": 'import words from "./words.json";\nexport const title: string = words.title;\n',
  "shared/words.json": JSON.stringify({ title: "Hello" }),
  "entrypoints/hello.test.ts": 'throw new Error("a test");\n'
};

function makeFixture(context: { after: (cleanUp: () => void) => void }) {
  const root = mkdtempSync(path.join(tmpdir(), "vscode-svelte-dev-task-"));
  context.after(() =>
    rmSync(root, {
      recursive: true,
      force: true
    })
  );
  for (const [file, content] of Object.entries(FIXTURE)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  return root;
}

function ask({ root, isDeclarationsWanted }: { root: string; isDeclarationsWanted: boolean }) {
  const answerFile = path.join(root, "answer.json");
  const { status, stderr } = spawnSync(process.execPath, ["--no-warnings", TASK], {
    cwd: root,
    encoding: "utf8",
    input: JSON.stringify({
      root,
      config: null,
      isDeclarationsWanted,
      isPagesWanted: false,
      pageImports: "served",
      isLoaderWanted: false,
      answerFile
    })
  });
  assert.equal(status, 0, stderr);
  const answer: { declarations: { inputs: string[] | null } | null } = JSON.parse(readFileSync(answerFile, "utf8"));
  return answer.declarations;
}

test("the dev task leaves the manifest alone when its declarations are not wanted", context => {
  const root = makeFixture(context);
  const declarations = ask({
    root,
    isDeclarationsWanted: false
  });
  assert.equal(declarations, null);
  assert.equal(readFileSync(path.join(root, "package.json"), "utf8"), MANIFEST);
});

test("the dev task names the files the declarations were read from", context => {
  const root = makeFixture(context);
  const inputs = ask({
    root,
    isDeclarationsWanted: true
  })?.inputs;
  assert.match(readFileSync(path.join(root, "package.json"), "utf8"), /fixture\.hello/);
  for (const file of ["entrypoints/hello.ts", "shared/index.ts", "shared/title.ts", "shared/words.json"]) {
    assert.ok(inputs?.includes(path.join(root, file)), file);
  }
  assert.ok(!inputs?.includes(path.join(root, "entrypoints/hello.test.ts")));
});

test("the dev task turns __MSG_key__ and the catalogs into what VS Code reads", context => {
  const root = makeFixture(context);
  const translatable = '{"default_locale":"en","description":"__MSG_about__"}';
  const manifest = Object.assign(JSON.parse(MANIFEST), JSON.parse(translatable));
  writeFileSync(path.join(root, "package.json"), JSON.stringify(manifest));
  mkdirSync(path.join(root, "_locales/en"), { recursive: true });
  const catalog = path.join(root, "_locales/en/messages.json");
  for (const message of ["About", "Edited"]) {
    writeFileSync(
      catalog,
      JSON.stringify({
        about: {
          message
        }
      })
    );
    ask({
      root,
      isDeclarationsWanted: true
    });
    assert.equal(JSON.parse(readFileSync(path.join(root, "package.nls.json"), "utf8")).about, message);
  }
  assert.equal(JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).description, "%about%");
});

test("the dev task names no files after a failure", context => {
  const root = makeFixture(context);
  rmSync(path.join(root, "shared/words.json"));
  const declarations = ask({
    root,
    isDeclarationsWanted: true
  });
  assert.deepEqual(declarations, { inputs: null });
});
