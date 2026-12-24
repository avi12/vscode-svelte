// The pages' server as `dev` starts it, over what its Vite config and the installed packages add: each is served, and an
// edit of it is an update the open page takes
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";

import { loadConfig } from "#commands/load-config.ts";

import { pagesCommand } from "./command.ts";

/**
 * Svelte's plugin, whose work the server does, and one that answers a virtual module and a virtual stylesheet of the
 * classes it saw, and rewrites scripts.
 */
const VITE_CONFIG = `import { readFileSync } from "node:fs";
import { svelte } from "@sveltejs/vite-plugin-svelte";
const word = new URL("./word.txt", import.meta.url);
const classes = new Set();
export default {
  plugins: [svelte(), {
    name: "words",
    resolveId: id => id === "virtual:word" ? "\\0virtual:word" : id === "virtual:classes.css" ? "/__classes.css" : undefined,
    load(id) {
      if (id === "/__classes.css") return [...classes].map(name => "." + name + "{}").join("");
      if (id !== "\\0virtual:word") return;
      this.addWatchFile(new URL(word).pathname.replace(/^\\/(\\w:)/, "$1"));
      return "export default " + JSON.stringify(readFileSync(word, "utf8"));
    },
    transform(code, id) {
      if (id.endsWith(".svelte")) for (const [, name] of code.matchAll(/class="([\\w-]+)"/g)) classes.add(name);
      return code.includes("__SHOUT__") ? code.replaceAll("__SHOUT__", '"HEY"') : null;
    }
  }]
};`;

const POSTCSS_CONFIG = `export default {
  plugins: [{ postcssPlugin: "tomato", Declaration(declaration) { declaration.value = declaration.value.replace("tomato", "red"); } }]
};`;

const FILES = {
  "package.json": JSON.stringify({ type: "module" }),
  "vite.config.ts": VITE_CONFIG,
  "postcss.config.mjs": POSTCSS_CONFIG,
  "word.txt": "one",
  "node_modules/ui-kit/package.json": JSON.stringify({
    type: "module",
    exports: {
      ".": {
        svelte: "./Badge.svelte"
      }
    }
  }),
  "node_modules/ui-kit/Badge.svelte": "<b>badge one</b>",
  "node_modules/old-kit/package.json": JSON.stringify({ main: "index.js" }),
  "node_modules/old-kit/index.js": `exports.old = "old one";`,
  "entrypoints/panel/main.ts": `import { mount } from "svelte";
import "virtual:classes.css";
import "./plain.css";
import App from "./App.svelte";
mount(App, { target: document.body });`,
  "entrypoints/panel/App.svelte": `<script>
  import Badge from "ui-kit";
  import { old } from "old-kit";
  import styles from "./card.module.css";
  import inline from "./inline.css?inline";
  import init from "./empty.wasm?init";
  import Ping from "./ping.js?worker";
  import { said } from "./said.ts";
  $effect(() => {
    using held = { [Symbol.dispose]() {} };
    const tock = new Worker(new URL("./tock.ts", import.meta.url));
    return () => tock.terminate();
  });
</script>
<Badge /><p class="first">{old}{styles.card}{inline}{init}{Ping}{said}</p>`,
  "entrypoints/panel/plain.css": `@import "./parts/part.css";
@import "@/shared/named.css";
p { color: tomato }`,
  "entrypoints/panel/parts/part.css": `.part { background: url("./part.svg") }`,
  "entrypoints/panel/parts/part.svg": "<svg/>",
  "shared/named.css": `.named { background: url("@/shared/named.svg#dark") }`,
  "shared/named.svg": "<svg/>",
  "entrypoints/panel/inline.css": `i { color: tomato; background: url("./parts/part.svg") }`,
  "entrypoints/panel/card.module.css": ".card { color: tomato }",
  "entrypoints/panel/empty.wasm": "\0asm\u0001\0\0\0",
  "entrypoints/panel/ping.js": `import { pong } from "./pong.js";
const { late } = await import("./late.ts");
self.postMessage(pong + late + new URL("./parts/part.svg", import.meta.url));`,
  "entrypoints/panel/late.ts": "export const late: string = import.meta.url;",
  "entrypoints/panel/pong.js": `export const pong = "pong one";`,
  "entrypoints/panel/said.ts": `import word from "virtual:word";
export const said: string = word + __SHOUT__;
export const again = () => new Worker(new URL("./tock.ts", import.meta.url));`,
  "entrypoints/panel/tock.ts": `const tock: string = "tock one";
self.postMessage(tock);`
};

const VIRTUAL_STYLE = "virtual:classes";
const UPDATE = /^update$/u;
const UPDATE_OR_RESTART = /^(?:update|restart)$/u;
const IMPORT = /(?:from|import)\s*\(?\s*"(\/@(?:m|dep)\/[^"]+)"/gu;
const MODULE_NAME = /\/([^/?]+)\?v=[^&]*(?:&q=([^&]*))?$/u;

async function freePort() {
  const server = createServer().listen(0, "localhost");
  await once(server, "listening");
  const address = server.address();
  server.close();
  assert.ok(typeof address === "object" && address !== null);
  return address.port;
}

function extension({ context, port }: { context: TestContext; port: number }) {
  const root = realpathSync.native(mkdtempSync(path.join(tmpdir(), "pages-hot-")));

  function write({ file, content }: { file: string; content: string }) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }

  const files = {
    ...FILES,
    "vscode-svelte.config.ts": `export default { dev: { server: { port: ${port} } } };`
  };
  for (const [file, content] of Object.entries(files)) {
    write({
      file,
      content
    });
  }

  // The repository has Svelte's plugin for its examples alone
  const packages = {
    svelte: "node_modules/svelte",
    vite: "node_modules/vite",
    "@sveltejs/vite-plugin-svelte": "examples/counter-view/node_modules/@sveltejs/vite-plugin-svelte"
  };
  const linked = Object.entries(packages).map(([name, folder]) => {
    const link = path.join(root, "node_modules", name);
    const installed = fileURLToPath(new URL(`../../../${folder}`, import.meta.url));
    mkdirSync(path.dirname(link), { recursive: true });
    symlinkSync(realpathSync.native(installed), link, "junction");
    return link;
  });
  /** What ends before the folder goes. */
  const running: (() => Promise<void>)[] = [];
  context.after(async () => {
    for (const close of running) {
      await close();
    }
    // The links go first, so nothing is removed through one
    for (const link of linked) {
      unlinkSync(link);
    }
    rmSync(root, {
      recursive: true,
      force: true,
      maxRetries: 10
    });
  });
  return {
    root,
    write,
    running
  };
}

interface Event {
  type: string;
  entry: string;
  page: number;
}

/** The server for the extension in `root`, and a page of it that takes every update. */
async function openPage({ root, running }: { root: string; running: (() => Promise<void>)[] }) {
  const command = await pagesCommand({
    root,
    config: await loadConfig(root)
  });
  assert.ok(command);
  const server = spawn(command.program, command.arguments, {
    env: {
      ...process.env,
      ...command.env
    },
    stdio: ["pipe", "pipe", "inherit"]
  });
  const leaving = new AbortController();
  running.push(async () => {
    leaving.abort();
    const ended = once(server, "exit");
    server.stdin.end();
    await ended;
  });
  await once(server.stdout, "data");
  const origin = `http://localhost:${command.port}`;
  const stream = await fetch(`${origin}/@web-hot/events?path=${encodeURIComponent("/panel/main.ts")}`, {
    signal: leaving.signal
  });
  assert.ok(stream.body);
  const reader = stream.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffered = "";

  async function nextEvent() {
    for (;;) {
      const [line, ...rest] = buffered.split("\n\n");
      if (rest.length > 0) {
        buffered = rest.join("\n\n");
        const data = line?.split("\n").find(found => found.startsWith("data:"));
        if (data) {
          const event: Event = JSON.parse(data.slice("data:".length));
          return event;
        }

        continue;
      }

      const { value, done } = await reader.read();
      assert.ok(!done, "the event stream ended");
      buffered += value;
    }
  }

  const hello = await nextEvent();
  /** Every module the entry reaches, by file name and query. */
  const modules = new Map<string, string>();
  const queue = [hello.entry];
  for (const url of queue) {
    const [, name = "", query] = MODULE_NAME.exec(url) ?? [];
    const key = query === undefined ? name : `${name}?${decodeURIComponent(query)}`;
    if (modules.has(key)) {
      continue;
    }

    modules.set(key, url);
    const response = await fetch(origin + url);
    const code = await response.text();
    assert.equal(response.status, 200, `${key}: ${code}`);
    queue.push(...Array.from(code.matchAll(IMPORT), ([, found = ""]) => found));
  }

  async function codeOf(name: string) {
    // The entry imports the virtual stylesheet before any other virtual module
    const found = name === VIRTUAL_STYLE ? [...modules].find(([key]) => key.endsWith(".vite-virtual")) : undefined;
    const url = found?.[1] ?? modules.get(name);
    assert.ok(url, `${name} is not among ${[...modules.keys()].join(", ")}`);
    const response = await fetch(origin + url);
    return response.text();
  }

  /**
   * Takes the next command and says it ran: an update of boundaries, or where `allowed` has it a run of the entry in
   * the page as it is.
   */
  async function takeUpdate(allowed: RegExp) {
    const event = await nextEvent();
    assert.match(event.type, allowed, JSON.stringify(event));
    await fetch(`${origin}/@web-hot/message`, {
      method: "POST",
      body: JSON.stringify({
        page: hello.page,
        report: {
          type: "applied",
          isOk: true,
          message: null
        }
      })
    });
  }

  return {
    codeOf,
    takeUpdate
  };
}

test("serves what the Vite config and installed packages add, and swaps each edit", async context => {
  const { root, write, running } = extension({
    context,
    port: await freePort()
  });
  const { codeOf, takeUpdate } = await openPage({
    root,
    running
  });

  const served = {
    "plain.css": /panel\/parts\/part\.svg[^]*\/shared\/named\.svg(?:\?v=[^#"]+)?#dark[^]*color: red/u,
    "card.module.css": /red/u,
    "inline.css?inline": /export default "i \{ color: red[^]*panel\/parts\/part\.svg[^]*import\.meta\.url/u,
    "empty.wasm?init": /WebAssembly\.instantiate/u,
    "ping.js?worker": /ping\.js\?[^"]*url[^]*type: "module"/u,
    "ping.js?worker&url=": /pong one[^]*await /u,
    "tock.ts?worker&url=": /tock one/u,
    "App.svelte": /using held = [^]*tock\.ts\?[^"]*worker/u,
    "said.ts": /HEY[^]*tock\.ts\?[^"]*worker/u,
    [VIRTUAL_STYLE]: /\.first/u,
    "Badge.svelte": /badge one/u
  };
  for (const [name, expected] of Object.entries(served)) {
    assert.match(await codeOf(name), expected, name);
  }

  const edits = [
    {
      file: "entrypoints/panel/parts/part.css",
      content: ".part { margin: 1px",
      module: "plain.css",
      expected: /throw new Error\(".*Unclosed block/u
    },
    {
      file: "entrypoints/panel/parts/part.css",
      content: ".part { margin: 2px }",
      module: "plain.css",
      expected: /margin: 2px/u
    },
    {
      file: "entrypoints/panel/plain.css",
      content: "p { margin: 1px; color: tomato }",
      module: "plain.css",
      expected: /margin: 1px/u,
      allowed: UPDATE
    },
    {
      file: "entrypoints/panel/plain.css",
      content: '@import "./parts/later.css";\np { margin: 1px; color: tomato }',
      module: "plain.css",
      expected: /throw new Error\(".*ENOENT/u
    },
    {
      file: "entrypoints/panel/parts/later.css",
      content: ".later { margin: 5px }",
      module: "plain.css",
      expected: /margin: 5px[^]*margin: 1px/u
    },
    {
      file: "entrypoints/panel/pong.js",
      content: "export const pong = ;",
      module: "ping.js?worker&url=",
      expected: /throw new Error\(".*pong\.js:1:21/u
    },
    {
      file: "entrypoints/panel/pong.js",
      content: `export const pong = "pong two";`,
      module: "ping.js?worker&url=",
      expected: /pong two/u
    },
    {
      file: "entrypoints/panel/late.ts",
      content: `export const late: string = "late two";`,
      module: "ping.js?worker&url=",
      expected: /late two/u
    },
    {
      file: "entrypoints/panel/tock.ts",
      content: `self.postMessage("tock two");`,
      module: "tock.ts?worker&url=",
      expected: /tock two/u
    },
    {
      file: "node_modules/ui-kit/Badge.svelte",
      content: "<b>badge two</b>",
      module: "Badge.svelte",
      expected: /badge two/u
    },
    {
      file: "postcss.config.mjs",
      content: POSTCSS_CONFIG.replace(`"red"`, `"blue"`),
      module: "plain.css",
      expected: /color: blue/u
    },
    {
      file: "entrypoints/panel/App.svelte",
      content: FILES["entrypoints/panel/App.svelte"].replace(`class="first"`, `class="second"`),
      module: VIRTUAL_STYLE,
      expected: /\.second/u
    }
  ];
  for (const { file, content, module, expected, allowed = UPDATE_OR_RESTART } of edits) {
    write({
      file,
      content
    });
    await takeUpdate(allowed);
    assert.match(await codeOf(module), expected, file);
  }
});
