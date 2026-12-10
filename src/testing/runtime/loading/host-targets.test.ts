import assert from "node:assert/strict";
import { renameSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";

import type * as loaderModule from "#runtime/loader.ts";
import { ensureServerBinary } from "#shared/native/native-binary.ts";
import { ENTRYPOINTS_FOLDER, PAGE_ENTRY, RUNTIME_FOLDER } from "#shared/protocol.ts";
import { HOST_VITE_FOLDER } from "#shared/vite/own-vite.ts";
import { fakeOf } from "#testing/runtime/fake-of.ts";
import { createFixture, ORIGIN_GLOBAL, STATE_GLOBAL } from "#testing/runtime/loader-fixture.ts";
import type { FixtureState } from "#testing/runtime/loader-fixture.ts";

const globals: Record<string, unknown> = globalThis;
const POLL_MILLISECONDS = 25;
const WAIT_MILLISECONDS = 15_000;
const ENTRYPOINT = `const events: string[] = Reflect.get(globalThis, "${STATE_GLOBAL}").events;
export default {
  kind: "extension",
  activate() { events.push("side on"); },
  deactivate() { events.push("side off"); }
};
`;

test("a changed host target stops or starts the entrypoint in the running desktop host", async context => {
  const fixture = createFixture();
  const state: FixtureState = {
    events: [],
    evaluations: {
      entry: 0,
      leaf: 0,
      other: 0,
      unused: 0
    },
    output: {},
    vscodeSeen: undefined,
    dependencySeen: undefined,
    secretsSeen: undefined,
    commands: {},
    originSeen: undefined
  };
  globals[STATE_GLOBAL] = state;
  function file(name: string) {
    return path.join(fixture.folder, ENTRYPOINTS_FOLDER, name);
  }
  writeFileSync(file("side.web.ts"), ENTRYPOINT);
  const { createLoader }: typeof loaderModule = createRequire(import.meta.url)(
    path.join(fixture.folder, RUNTIME_FOLDER, "loader.cjs")
  );
  const extension = createLoader({
    root: fixture.folder,
    packageFolder: HOST_VITE_FOLDER,
    rootAlias: true,
    entrypointsFolder: ENTRYPOINTS_FOLDER,
    pageEntry: PAGE_ENTRY,
    swapMessage: "Swapped",
    originGlobal: ORIGIN_GLOBAL,
    origin: "http://localhost:5173",
    serverBinary: ensureServerBinary()
  });
  await extension.activate(fakeOf({ subscriptions: [] }));
  context.after(async () => {
    await extension.deactivate();
    rmSync(fixture.folder, {
      recursive: true,
      force: true
    });
    delete globals[STATE_GLOBAL];
  });

  function sideEvents() {
    return state.events.filter(event => event.startsWith("side"));
  }
  async function renamed({ from, to, expected }: { from: string; to: string; expected: string[] }) {
    // A watcher may take two quick changes of a folder for one
    await setTimeout(POLL_MILLISECONDS * 10);
    renameSync(file(from), file(to));
    const deadline = performance.now() + WAIT_MILLISECONDS;
    while (sideEvents().length < expected.length && performance.now() < deadline) {
      await setTimeout(POLL_MILLISECONDS);
    }
    assert.deepEqual(sideEvents(), expected, `${from} to ${to}`);
  }

  assert.deepEqual(sideEvents(), [], "a web-only entrypoint ran on desktop");
  await renamed({
    from: "side.web.ts",
    to: "side.node.ts",
    expected: ["side on"]
  });
  await renamed({
    from: "side.node.ts",
    to: "side.ts",
    expected: ["side on", "side off", "side on"]
  });
  await renamed({
    from: "side.ts",
    to: "side.web.ts",
    expected: ["side on", "side off", "side on", "side off"]
  });
});
