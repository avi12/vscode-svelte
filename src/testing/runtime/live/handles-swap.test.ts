import assert from "node:assert/strict";
import type { ChildProcess } from "node:child_process";
import { appendFileSync, copyFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";

import type * as loaderModule from "#runtime/loader.ts";
import { ensureServerBinary } from "#shared/native/native-binary.ts";
import { ENTRYPOINTS_FOLDER, PAGE_ENTRY, RUNTIME_FOLDER } from "#shared/protocol.ts";
import { HOST_VITE_FOLDER } from "#shared/vite/own-vite.ts";
// Hot swaps in the real loader: what a generation left running outside its `subscriptions` ends with it, and what an
// unchanged module made when it was evaluated goes on, as do child processes
import { fakeOf } from "#testing/runtime/fake-of.ts";
import { createFixture, ORIGIN_GLOBAL, STATE_GLOBAL } from "#testing/runtime/loader-fixture.ts";
import { until } from "#testing/runtime/relay/upstream-server.ts";

/** Time for a timer that should be gone to show itself. */
const SETTLE_MILLISECONDS = 200;
const STATE = `const state = Reflect.get(globalThis, "${STATE_GLOBAL}");
const tick = (name: string) => () => { state.ticks[name] = (state.ticks[name] ?? 0) + 1; };`;

/** The fixture's global. */
interface State {
  events: string[];
  evaluations: Record<string, number>;
  output: Record<string, string[]>;
  commands: Record<string, () => void>;
  ticks: Record<string, number>;
  contexts: [string, unknown][];
  child?: ChildProcess;
  resume: Record<string, () => void>;
}

function shared(version: number) {
  return `${STATE}
setInterval(tick("shared ${version}"), 10);
export const nothing = 0;
`;
}

function main(version: number) {
  return `import { spawn } from "node:child_process";
import { setInterval as every } from "node:timers";
import { setTimeout as sleep } from "timers/promises";
import * as vscode from "vscode";
import "../lib/shared.ts";
import { swapMemory } from "../lib/swap-memory.ts";
${STATE}
export default { kind: "extension", async activate() {
  setInterval(tick("global ${version}"), 10);
  every(tick("imported ${version}"), 10);
  const poll = () => { tick("chain ${version}")(); setTimeout(poll, 10); };
  poll();
  (async () => { for (;;) { await sleep(10); tick("slept ${version}")(); } })();
  new Promise<void>(resolve => { state.resume["${version}"] = resolve; })
    .then(() => setInterval(tick("late ${version}"), 10));
  const memory = swapMemory("child");
  const child = (memory.take() as ReturnType<typeof spawn> | undefined)
    ?? spawn(process.execPath, ["-e", "process.stdin.pipe(process.stdout)"]);
  memory.keep(child);
  child.stdout?.removeAllListeners("data").on("data", () => tick("echo ${version}")());
  child.stdin?.write("ping");
  state.child = child;
  await vscode.commands.executeCommand("setContext", "only.${version}", true);
  await vscode.commands.executeCommand("setContext", "every", ${version});
  state.events.push("activated ${version}");
} };
`;
}

const KINDS = ["global", "imported", "chain", "slept"];

test("a swap ends the timers and context keys of the generation before, not a handed-over process", async context => {
  const fixture = createFixture();
  const state: State = {
    events: [],
    evaluations: {},
    output: {},
    commands: {},
    ticks: {},
    contexts: [],
    resume: {}
  };
  Object.assign(globalThis, { [STATE_GLOBAL]: state });
  appendFileSync(
    path.join(fixture.folder, "node_modules/vscode/index.js"),
    `exports.commands.executeCommand = async (command, key, value) => { state.contexts.push([key, value]); };`
  );
  const entry = path.join(fixture.folder, ENTRYPOINTS_FOLDER, "main.ts");
  writeFileSync(fixture.source("shared.ts"), shared(1));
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
  context.after(async () => {
    if (isActive) {
      await extension.deactivate();
    }

    rmSync(fixture.folder, {
      recursive: true,
      force: true
    });
  });
  await extension.activate(fakeOf({ subscriptions: [] }));

  function ticking(name: string) {
    const from = state.ticks[name] ?? 0;
    return until({
      condition: () => (state.ticks[name] ?? 0) > from,
      description: `${name}, ${state.output["vscode-svelte"]?.join("\n")}`
    });
  }
  async function stopped(names: string[]) {
    await setTimeout(SETTLE_MILLISECONDS);
    const before = names.map(name => state.ticks[name]);
    await setTimeout(SETTLE_MILLISECONDS);
    assert.deepEqual(
      names.map(name => state.ticks[name]),
      before,
      names.join()
    );
  }

  await Promise.all([...KINDS.map(kind => ticking(`${kind} 1`)), ticking("shared 1")]);
  await until({
    condition: () => (state.ticks["echo 1"] ?? 0) > 0,
    description: "the process to answer"
  });
  const first = state.child;
  context.after(() => first?.kill());
  writeFileSync(entry, main(2));
  await Promise.all(KINDS.map(kind => ticking(`${kind} 2`)));
  await stopped(KINDS.map(kind => `${kind} 1`));
  await ticking("shared 1");
  state.resume["1"]?.();
  await stopped(["late 1"]);
  // The one ping of the new version, answered perhaps before now
  await until({
    condition: () => (state.ticks["echo 2"] ?? 0) > 0,
    description: "the handed-over process to answer"
  });
  assert.equal(state.child, first);
  assert.equal(first?.exitCode, null);
  assert.equal(first?.signalCode, null);
  await until({
    condition: () => state.contexts.some(([key, value]) => key === "only.1" && value === undefined),
    description: "the first key to be reset"
  });
  assert.deepEqual(
    state.contexts.filter(([key, value]) => key === "every" && value === undefined),
    []
  );

  writeFileSync(fixture.source("shared.ts"), shared(2));
  await ticking("shared 2");
  await stopped(["shared 1"]);

  isActive = false;
  await extension.deactivate();
  await stopped([...KINDS.map(kind => `${kind} 2`), "shared 2"]);
  assert.ok(state.contexts.some(([key, value]) => key === "every" && value === undefined));
});
