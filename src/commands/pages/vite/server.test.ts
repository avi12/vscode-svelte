// The pages' Vite as `dev` starts it: installed sources are compiled, rune modules keep their state, and an edit of
// each kind of module is an update, never a reload
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";

import { sourceAliases, SourceSide } from "#shared/installed/source-packages.ts";

import { startVitePages } from "./server.ts";

/** A Svelte plugin of the extension's config, without hot updates of its own. */
const VITE_CONFIG = `import { compile, compileModule } from "svelte/compiler";
export default {
  plugins: [{
    name: "vite-plugin-svelte",
    transform(code, id) {
      if (id.endsWith(".svelte")) return compile(code, { filename: id, dev: true, css: "injected" }).js;
      if (id.endsWith(".svelte.js")) return compileModule(code, { filename: id, dev: true }).js;
    }
  }]
};`;

const IMPORT = /from "([^"]+)"/gu;

async function freePort() {
  const server = createServer().listen(0, "localhost");
  await once(server, "listening");
  const address = server.address();
  server.close();
  assert.ok(typeof address === "object" && address !== null);
  return address.port;
}

function extension({ context, port }: { context: TestContext; port: number }) {
  const root = realpathSync.native(mkdtempSync(path.join(tmpdir(), "vite-pages-")));
  const linked = ["svelte", "vite"].map(name => ({
    link: path.join(root, "node_modules", name),
    installed: fileURLToPath(new URL(`../../../../node_modules/${name}`, import.meta.url))
  }));
  context.after(() => {
    const mirrored = sourceAliases({
      root,
      side: SourceSide.PAGES
    });
    // `<mirrors>/<name>/package`; the links go first, so nothing is removed through one
    const mirrors = mirrored.map(([, folder]) => path.resolve(folder, "../.."));
    for (const { link } of linked) {
      unlinkSync(link);
    }
    for (const folder of [root, ...mirrors]) {
      rmSync(folder, {
        recursive: true,
        force: true
      });
    }
  });

  function write({ file, content }: { file: string; content: string }) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }

  const files = {
    "package.json": JSON.stringify({
      type: "module",
      dependencies: {
        "@ui/kit": "1"
      }
    }),
    "vscode-svelte.config.ts": `export const config = { port: ${port}, rootAlias: true };`,
    "vite.config.ts": VITE_CONFIG,
    "node_modules/@ui/kit/package.json": JSON.stringify({
      type: "module",
      exports: {
        ".": {
          svelte: "./Button.svelte"
        }
      }
    }),
    "node_modules/@ui/kit/Button.svelte": "<button></button>",
    "entrypoints/panel/main.ts": `import { mount } from "svelte";
import App from "./App.svelte";
import { word } from "./word.js";
mount(App, { target: document.body, props: { word } });`,
    "entrypoints/panel/App.svelte": `<script>
  import Button from "@ui/kit";
  import { count } from "./count.svelte.js";
</script>
<Button />{count()}`,
    "entrypoints/panel/word.js": `export const word = "one";`,
    "entrypoints/panel/count.svelte.js": `let value = $state(0);
export function count() { return value++; }`
  };
  for (const [file, content] of Object.entries(files)) {
    write({
      file,
      content
    });
  }
  for (const { link, installed } of linked) {
    symlinkSync(realpathSync.native(installed), link, "junction");
  }
  return {
    root,
    write
  };
}

test("compiles installed sources, keeps rune state and swaps each kind of edit", async context => {
  const { root, write } = extension({
    context,
    port: await freePort()
  });
  const { server, origin } = await startVitePages(root);
  const socket = new WebSocket(`${origin.replace("http", "ws")}/?token=${server.config.webSocketToken}`, "vite-hmr");
  context.after(async () => {
    socket.close();
    await server.close();
  });
  await once(socket, "message");

  async function load(url: string) {
    const response = await fetch(new URL(url, origin));
    assert.equal(response.status, 200, url);
    return response.text();
  }

  async function importsOf(url: string) {
    const code = await load(url);
    return Array.from(code.matchAll(IMPORT), ([, found = ""]) => found);
  }

  function importNamed({ imports, name }: { imports: string[]; name: string }) {
    const found = imports.find(url => url.includes(name));
    assert.ok(found, name);
    return found;
  }

  const entry = await importsOf("/panel/main.ts");
  const component = await importsOf(
    importNamed({
      imports: entry,
      name: "App.svelte"
    })
  );
  const button = importNamed({
    imports: component,
    name: "Button.svelte"
  });
  assert.match(button, /vscode-svelte-sources/u);
  assert.match(await load(button), /svelte/u);
  const runes = await load(
    importNamed({
      imports: component,
      name: "count.svelte.js"
    })
  );
  assert.match(runes, /__runes\.rune\(/u);
  await load(
    importNamed({
      imports: entry,
      name: "word.js"
    })
  );

  async function swapOf({ file, content }: { file: string; content: string }) {
    const message = once(socket, "message");
    write({
      file: `entrypoints/panel/${file}`,
      content
    });
    const [event] = await message;
    return JSON.parse(String(event.data)).type;
  }

  const edits = {
    "word.js": `export const word = "two";`,
    "count.svelte.js": `let value = $state(1);
export function count() { return value++; }`,
    "App.svelte": "<p></p>"
  };
  for (const [file, content] of Object.entries(edits)) {
    assert.equal(
      await swapOf({
        file,
        content
      }),
      "update",
      file
    );
  }
});
