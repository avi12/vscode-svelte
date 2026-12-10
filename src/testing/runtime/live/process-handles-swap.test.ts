import assert from "node:assert/strict";
import { once } from "node:events";
import { appendFileSync, copyFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer, type Server, type Socket } from "node:net";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import type * as loaderModule from "#runtime/loader.ts";
import { ensureServerBinary } from "#shared/native/native-binary.ts";
import { ENTRYPOINTS_FOLDER, PAGE_ENTRY, RUNTIME_FOLDER } from "#shared/protocol.ts";
import { HOST_VITE_FOLDER } from "#shared/vite/own-vite.ts";
// Hot swaps in the real loader: servers, sockets, watchers, workers, process listeners and global timers, the
// extension's own or a dependency's, end with the generation that made them; others in the host are left alone
import { fakeOf } from "#testing/runtime/fake-of.ts";
import { createFixture, ORIGIN_GLOBAL, STATE_GLOBAL } from "#testing/runtime/loader-fixture.ts";
import { until } from "#testing/runtime/relay/upstream-server.ts";

const SETTLE_MILLISECONDS = 200;
const PROCESS_EVENT = "vscode-svelte-handles-test";

/** What one version of the entrypoint made, to look at once it is swapped out. */
interface Made {
  server: Server;
  socket: Socket;
  isWatchClosed: boolean;
  isWorkerGone: boolean;
}

interface State {
  evaluations: Record<string, number>;
  output: Record<string, string[]>;
  commands: Record<string, () => void>;
  ticks: Record<string, number>;
  made: Record<string, Made>;
  topLevel: Server[];
  handedOver: Server[];
  upstream: number;
  watched: string;
}

const STATE = `const state = Reflect.get(globalThis, "${STATE_GLOBAL}");
const tick = (name: string) => () => { state.ticks[name] = (state.ticks[name] ?? 0) + 1; };`;

function listener(version: number) {
  return `import net from "node:net";
${STATE}
state.topLevel.push(net.createServer().listen(0));
export const version = ${version};
`;
}

function main(version: number) {
  return `import { watch } from "node:fs";
import net, { createServer } from "node:net";
import { Worker } from "node:worker_threads";
import dependency from "dependency";
import "../lib/listener.ts";
import { swapMemory } from "../lib/swap-memory.ts";
${STATE}
export default { kind: "extension", activate() {
  const server = createServer().listen(0);
  const socket = net.connect(state.upstream, "127.0.0.1");
  const watcher = watch(state.watched);
  const worker = new Worker("setInterval(() => {}, 1000)", { eval: true });
  const made = { server, socket, isWatchClosed: false, isWorkerGone: false };
  watcher.on("close", () => { made.isWatchClosed = true; });
  worker.on("exit", () => { made.isWorkerGone = true; });
  process.on("${PROCESS_EVENT}", tick("listener ${version}"));
  globalThis.setInterval(tick("global ${version}"), 10);
  dependency.every(tick("dependency ${version}"));
  const memory = swapMemory("server");
  const handed = (memory.take() as ReturnType<typeof createServer> | undefined) ?? createServer().listen(0);
  memory.keep(handed);
  state.handedOver.push(handed);
  state.made["${version}"] = made;
} };
`;
}

test("a swap ends what a generation made, and only that", async context => {
  const fixture = createFixture();
  const accepted: Socket[] = [];
  const upstream = createServer(socket => accepted.push(socket)).listen(0, "127.0.0.1");
  await once(upstream, "listening");
  const address = upstream.address();
  assert.ok(typeof address === "object" && address);
  const state: State = {
    evaluations: {},
    output: {},
    commands: {},
    ticks: {},
    made: {},
    topLevel: [],
    handedOver: [],
    upstream: address.port,
    watched: fixture.folder
  };
  Object.assign(globalThis, { [STATE_GLOBAL]: state });
  appendFileSync(
    path.join(fixture.folder, "node_modules/dependency/index.js"),
    `\nexports.every = tick => setInterval(tick, 10);`
  );
  const entry = path.join(fixture.folder, ENTRYPOINTS_FOLDER, "main.ts");
  writeFileSync(fixture.source("listener.ts"), listener(1));
  copyFileSync(new URL("../../../entrypoint/swap-memory.ts", import.meta.url), fixture.source("swap-memory.ts"));
  writeFileSync(entry, main(1));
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
    serverBinary: ensureServerBinary()
  });
  let isActive = true;
  let outside = 0;
  const outsider = setInterval(() => {
    outside += 1;
  }, 10);
  context.after(async () => {
    if (isActive) {
      await extension.deactivate();
    }

    clearInterval(outsider);
    for (const socket of accepted) {
      socket.destroy();
    }
    upstream.close();
    for (const server of state.handedOver) {
      server.close();
    }
    rmSync(fixture.folder, {
      recursive: true,
      force: true
    });
  });
  await extension.activate(fakeOf({ subscriptions: [] }));

  function log() {
    return state.output["vscode-svelte"]?.join("\n") ?? "";
  }
  function ticking(name: string) {
    const from = state.ticks[name] ?? 0;
    return until({
      condition: () => (state.ticks[name] ?? 0) > from,
      description: `${name}, ${log()}`
    });
  }
  async function stopped(names: string[]) {
    await sleep(SETTLE_MILLISECONDS);
    const before = names.map(name => state.ticks[name]);
    await sleep(SETTLE_MILLISECONDS);
    assert.deepEqual(
      names.map(name => state.ticks[name]),
      before,
      names.join()
    );
  }
  function emit() {
    const emitter: NodeJS.EventEmitter = process;
    emitter.emit(PROCESS_EVENT);
  }
  function ended({ server, socket, isWatchClosed, isWorkerGone }: Made) {
    return !server.listening && socket.destroyed && isWatchClosed && isWorkerGone;
  }

  await Promise.all([ticking("global 1"), ticking("dependency 1")]);
  const first = state.made["1"];
  assert.ok(first?.server.listening, log());
  writeFileSync(entry, main(2));
  await Promise.all([ticking("global 2"), ticking("dependency 2")]);
  await stopped(["global 1", "dependency 1"]);
  await until({
    condition: () => ended(first),
    description: `the first generation's handles to end, ${log()}`
  });
  emit();
  assert.equal(state.ticks["listener 1"], undefined);
  assert.equal(state.ticks["listener 2"], 1);
  assert.equal(state.handedOver[1], state.handedOver[0]);
  assert.ok(state.handedOver[0]?.listening);
  // An unchanged module is not evaluated again, so what it made goes on
  assert.equal(state.topLevel.length, 1);
  assert.ok(state.topLevel[0]?.listening);

  writeFileSync(fixture.source("listener.ts"), listener(2));
  await until({
    condition: () => state.topLevel.length === 2 && state.topLevel[0]?.listening === false,
    description: `the edited module's server to end, ${log()}`
  });
  assert.ok(state.topLevel[1]?.listening);

  const second = state.made["2"];
  assert.ok(second);
  isActive = false;
  await extension.deactivate();
  await until({
    condition: () => ended(second) && state.topLevel[1]?.listening === false,
    description: "everything to end with the extension"
  });
  await stopped(["global 2", "dependency 2"]);
  const before = outside;
  await sleep(SETTLE_MILLISECONDS);
  assert.ok(outside > before && upstream.listening);
});
