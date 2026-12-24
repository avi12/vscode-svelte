import assert from "node:assert/strict";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";

import * as compiler from "./compiler.ts";

const PACKAGE_FOLDER = fileURLToPath(new URL("../../../..", import.meta.url));

const CONFIG = `import { readFileSync } from "node:fs";
const data = new URL("./data.txt", import.meta.url);
export default {
  plugins: [{
    name: "words",
    resolveId: id => id === "virtual:word" ? "\0virtual:word" : undefined,
    load(id) {
      if (id !== "\0virtual:word") return;
      this.addWatchFile("data.txt");
      return "export default " + JSON.stringify(readFileSync(data, "utf8"));
    },
    transform: code => code.replace("__SHOUT__", '"HEY"')
  }]
};
`;

async function project(context: TestContext) {
  const root = (await realpath(await mkdtemp(path.join(tmpdir(), "plugins-")))).replaceAll("\\", "/");
  context.after(() =>
    rm(root, {
      recursive: true,
      force: true
    })
  );
  await writeFile(`${root}/vite.config.mjs`, CONFIG);
  await writeFile(`${root}/data.txt`, "one");
  await writeFile(`${root}/other.ts`, "export {};");
  const made = await compiler.createPluginCompiler({
    root,
    packageFolder: PACKAGE_FOLDER,
    configFile: `${root}/vite.config.mjs`,
    stubFolder: root
  });
  context.after(made.close);
  return {
    root,
    ...made
  };
}

test("transforms a script and sends an import a plugin answers to a stub, whose load names its inputs", async context => {
  const { root, compile } = await project(context);
  const made = await compile({
    id: `${root}/main.ts`,
    source: `import word from "virtual:word";\nimport "./other.ts";\nexport const said: string = word + __SHOUT__;\n`
  });
  assert.match(made.code ?? "", /\+ "HEY"/u);
  assert.match(made.code ?? "", /"\.\/other\.ts"/u);
  const [, stub = ""] = /from "([^"]+\.vite-virtual)"/u.exec(made.code ?? "") ?? [];
  const virtual = {
    id: stub,
    source: await readFile(stub, "utf8")
  };
  const loaded = await compile(virtual);
  assert.match(loaded.code ?? "", /export default "one"/u);
  assert.deepEqual(loaded.inputs, [`${root}/data.txt`]);
  await writeFile(`${root}/data.txt`, "two");
  assert.match((await compile(virtual)).code ?? "", /export default "two"/u);
});

test("sends the helper of a compiled decorator to a stub, as no package of it is installed", async context => {
  const { root, compile } = await project(context);
  await writeFile(`${root}/tsconfig.json`, '{ "compilerOptions": { "experimentalDecorators": true } }');
  const made = await compile({
    id: `${root}/main.ts`,
    source: "const mark = (made: unknown) => made;\n@mark\nexport class Marked {}\n"
  });
  assert.doesNotMatch(made.code ?? "", /@oxc-project\/runtime/u);
  assert.match(made.code ?? "", /from "[^"]+\.vite-virtual"/u);
});

test("leaves a file that is no script and that no plugin touches, and says why a module fails", async context => {
  const { root, compile } = await project(context);
  const json = await compile({
    id: `${root}/value.json`,
    source: "{}"
  });
  assert.equal(json.code, null);
  const broken = await compile({
    id: `${root}/broken.ts`,
    source: "const = ;"
  });
  assert.ok(broken.error);
});

const HOOKS = `export default {
  plugins: [{
    name: "hooks",
    configureServer(server) {
      this.server = server;
      globalThis.pluginServer = server;
    },
    handleHotUpdate({ file, server }) {
      if (!file.endsWith("quiet.ts")) return;
      server.ws.send("quiet:changed", file.length);
      return [];
    },
    load: id => (id.endsWith("note.txt?raw") ? "export default 'loaded';" : undefined),
    buildEnd() {
      globalThis.pluginEnded = true;
    }
  }]
};
`;

test("runs configureServer and the hooks of an edit, loads a ?raw import and ends the plugins", async context => {
  const root = (await realpath(await mkdtemp(path.join(tmpdir(), "hooks-")))).replaceAll("\\", "/");
  context.after(() =>
    rm(root, {
      recursive: true,
      force: true
    })
  );
  await writeFile(`${root}/vite.config.mjs`, HOOKS);
  await writeFile(`${root}/note.txt`, "written");
  await writeFile(`${root}/quiet.ts`, "export const quiet = 1;");
  const sent: unknown[] = [];
  const { compile, close } = await compiler.createPluginCompiler({
    root,
    packageFolder: PACKAGE_FOLDER,
    configFile: `${root}/vite.config.mjs`,
    stubFolder: root,
    send: payload => sent.push(payload)
  });
  const quiet = {
    id: `${root}/quiet.ts`,
    source: "export const quiet = 1;"
  };
  assert.equal((await compile(quiet)).isHandled, false);
  await writeFile(`${root}/quiet.ts`, "export const quiet = 2;");
  assert.equal((await compile(quiet)).isHandled, true);
  assert.equal(sent.length, 1);
  const main = await compile({
    id: `${root}/main.ts`,
    source: `import note from "./note.txt?raw";
export { note };
`
  });
  assert.match(main.code ?? "", /\.vite-virtual/u);
  await close();
  assert.equal(Object(globalThis).pluginEnded, true);
});
