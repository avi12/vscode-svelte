import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";

import type * as loaderModule from "#runtime/loader.ts";
import { Binary, ensureServerBinary } from "#shared/native/native-binary.ts";
import { ENTRYPOINTS_FOLDER, PAGE_ENTRY, RUNTIME_FOLDER } from "#shared/protocol.ts";
import { HOST_VITE_FOLDER } from "#shared/vite/own-vite.ts";
// Hot swaps in the real loader while host modules wait on the web: the server is asked once, and the new code, or
// the new request handler, gets the whole response
import { fakeOf } from "#testing/runtime/fake-of.ts";
import { createFixture, ORIGIN_GLOBAL, STATE_GLOBAL } from "#testing/runtime/loader-fixture.ts";
import { until, upstream } from "#testing/runtime/relay/upstream-server.ts";

const DEFINE = path.join(HOST_VITE_FOLDER, "src/entrypoint/define.ts");
const SEND_COMMAND = "e2e.send";

/** The fixture's global: what the host modules record, and the commands they register. */
interface State {
  events: string[];
  evaluations: Record<string, number>;
  output: Record<string, string[]>;
  commands: Record<string, () => void>;
}

/** Versions of the entrypoint files, each rewritten on its own, as an edit of one file is. */
function sources({ folder, url }: { folder: string; url: string }) {
  const define = path.relative(path.join(folder, ENTRYPOINTS_FOLDER), DEFINE).replaceAll("\\", "/");
  const events = `const events = Reflect.get(globalThis, "${STATE_GLOBAL}").events;`;
  return {
    /** Asks the web while it activates. */
    ask: (version: number) => `${events}
export default { kind: "extension", activate() {
  events.push("ask ${version}");
  fetch("${url}/data").then(response => response.text()).then(text => events.push(\`ask ${version}: \${text}\`), () => {});
} };
`,
    /** Imports the request entrypoint, and sends through it when its command runs. */
    sender: (version: number) => `import { defineCommand } from "${define}";
import summary from "./summary.ts";
${events}
events.push("sender ${version}");
export default defineCommand({
  command: "${SEND_COMMAND}",
  callback: () => summary.send({ input: "${url}/summary", tag: "sent" })
});
`,
    summary: (version: number) => `import { defineRequest } from "${define}";
${events}
events.push("summary ${version}");
export default defineRequest<string>({
  id: "summary",
  async onResponse({ response, tag }) {
    events.push(\`handler ${version}: \${tag} \${await response.text()}\`);
  }
});
`
  };
}

/** The loader over a fixture whose entrypoints are those above, all at version 1. */
async function start(context: TestContext) {
  const server = await upstream(context);
  const fixture = createFixture();
  const state: State = {
    events: [],
    evaluations: {},
    output: {},
    commands: {}
  };
  Object.assign(globalThis, { [STATE_GLOBAL]: state });
  const versions = sources({
    folder: fixture.folder,
    url: server.url
  });
  const entrypoints = path.join(fixture.folder, ENTRYPOINTS_FOLDER);
  function write({ name, version }: { name: keyof typeof versions; version: number }) {
    writeFileSync(path.join(entrypoints, `${name}.ts`), versions[name](version));
  }
  rmSync(path.join(entrypoints, "main.ts"));
  for (const name of ["ask", "sender", "summary"] as const) {
    write({
      name,
      version: 1
    });
  }
  const { createLoader }: typeof loaderModule = createRequire(import.meta.url)(
    path.join(fixture.folder, RUNTIME_FOLDER, "loader.cjs")
  );
  const extension = createLoader({
    root: fixture.folder,
    packageFolder: HOST_VITE_FOLDER,
    entrypointsFolder: ENTRYPOINTS_FOLDER,
    pageEntry: PAGE_ENTRY,
    rootAlias: true,
    swapMessage: "swap",
    originGlobal: ORIGIN_GLOBAL,
    origin: "http://localhost:5173",
    serverBinary: ensureServerBinary(),
    relayBinary: ensureServerBinary({ name: Binary.RELAY })
  });
  context.after(async () => {
    await extension.deactivate();
    rmSync(fixture.folder, {
      recursive: true,
      force: true
    });
  });
  await extension.activate(fakeOf({ subscriptions: [] }));
  function seen(event: string) {
    return until({
      condition: () => state.events.includes(event),
      description: `${event}, after ${state.events.join("; ")}`
    });
  }
  return {
    server,
    state,
    write,
    seen
  };
}

test("a swap mid-request asks the server once and gives the new code the response", async context => {
  const { server, write, seen } = await start(context);
  const hit = await server.hit(0);
  write({
    name: "ask",
    version: 2
  });
  await seen("ask 2");
  hit.response.end("body");
  await seen("ask 2: body");
  assert.equal(server.hits.length, 1);
});

test("an edit of an imported request entrypoint hands its response to the new handler", async context => {
  const { server, state, write, seen } = await start(context);
  state.commands[SEND_COMMAND]?.();
  await server.hit(1);
  const summary = server.hits.find(({ url }) => url === "/summary");
  assert.ok(summary);
  write({
    name: "summary",
    version: 2
  });
  await seen("summary 2");
  await until({
    condition: () => state.output["vscode-svelte"]?.some(line => line.startsWith("Swapped")) ?? false,
    description: "the swap to finish"
  });
  summary.response.end("body");
  await until({
    condition: () => state.events.some(event => event.startsWith("handler")),
    description: "a handler"
  });
  assert.deepEqual(
    state.events.filter(event => event.startsWith("handler")),
    ["handler 2: sent body"],
    state.output["vscode-svelte"]?.join("\n")
  );
});
