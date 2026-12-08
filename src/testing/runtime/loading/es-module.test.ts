import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { setTimeout } from "node:timers/promises";

import type * as loaderModule from "#runtime/loader.cjs";
import { ensureServerBinary } from "#shared/native/native-binary.ts";
import { ENTRYPOINTS_FOLDER, PAGE_ENTRY, RUNTIME_FOLDER } from "#shared/protocol.ts";
import { HOST_VITE_FOLDER } from "#shared/vite/own-vite.ts";
import { createFixture, ORIGIN_GLOBAL, STATE_GLOBAL } from "#testing/runtime/loader-fixture.ts";
import type { FixtureState } from "#testing/runtime/loader-fixture.ts";

type Loader = ReturnType<typeof loaderModule.createLoader>;

const globals = Object(globalThis);

const SIGNAL_FILE = "vscode-svelte.signal";
const TIMEOUT_MILLISECONDS = 10_000;
const POLL_MILLISECONDS = 20;
/** The watcher takes a second write of a file only after this long. */
const EDIT_GAP_MILLISECONDS = 600;

/** An ES module dependency, which Node runs itself, importing `vscode` by name. */
const DEPENDENCY_SOURCE = `import * as vscode from "vscode";
export default { window: () => vscode.window };
`;

/** The leaf with a top-level `await`, which settles with the version or rejects. */
function awaitingLeaf({ version, isRejected = false }: { version: number; isRejected?: boolean }) {
  const settled = isRejected ? 'Promise.reject(new Error("rejected leaf"))' : `Promise.resolve(${version})`;
  return `export const version = await new Promise(resolve => setImmediate(resolve)).then(() => ${settled});
export const throwsOnActivate = false;
export const throwsOnDeactivate = false;
`;
}

async function waitFor({ condition, description }: { condition: () => boolean; description: string }) {
  const deadline = performance.now() + TIMEOUT_MILLISECONDS;
  while (!condition()) {
    assert.ok(performance.now() < deadline, `timed out waiting for ${description}`);
    await setTimeout(POLL_MILLISECONDS);
  }
}

describe("a host of ES modules under dev", () => {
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
  const context = {
    extensionPath: fixture.folder,
    subscriptions: new Array<{ dispose(): void }>()
  } satisfies Parameters<Loader["activate"]>[0] & { extensionPath: string };
  let extension: Loader;

  async function activations(version: number) {
    await waitFor({
      condition: () => state.events.at(-1) === `activate ${version}`,
      description: `generation ${version}`
    });
  }

  before(async () => {
    globals[STATE_GLOBAL] = state;
    const dependency = path.join(fixture.folder, "node_modules/dependency");
    writeFileSync(
      path.join(dependency, "package.json"),
      JSON.stringify({
        name: "dependency",
        type: "module",
        exports: "./index.js"
      })
    );
    writeFileSync(path.join(dependency, "index.js"), DEPENDENCY_SOURCE);
    writeFileSync(fixture.source("leaf.ts"), awaitingLeaf({ version: 1 }));
    const { createLoader }: typeof loaderModule = createRequire(import.meta.url)(
      path.join(fixture.folder, RUNTIME_FOLDER, "loader.cjs")
    );
    extension = createLoader({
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
    await extension.activate(context);
  });

  after(async () => {
    await extension.deactivate();
    rmSync(fixture.folder, {
      recursive: true,
      force: true
    });
    delete globals[STATE_GLOBAL];
  });

  it("activates after a top-level await, with the live API for a dependency's import of vscode", () => {
    assert.deepEqual(state.events, ["activate 1"]);
    assert.ok(state.vscodeSeen);
    assert.equal(state.dependencySeen, state.vscodeSeen);
  });

  it("swaps a module with a top-level await", async () => {
    writeFileSync(fixture.source("leaf.ts"), awaitingLeaf({ version: 2 }));
    await activations(2);
  });

  it("keeps the running generation when the await rejects, and swaps once it is fixed", async () => {
    await setTimeout(EDIT_GAP_MILLISECONDS);
    writeFileSync(
      fixture.source("leaf.ts"),
      awaitingLeaf({
        version: 3,
        isRejected: true
      })
    );
    await waitFor({
      condition: () => Object.values(state.output).flat().join("\n").includes("rejected leaf"),
      description: "the failure"
    });
    assert.equal(state.events.at(-1), "activate 2");
    await setTimeout(EDIT_GAP_MILLISECONDS);
    writeFileSync(fixture.source("leaf.ts"), awaitingLeaf({ version: 4 }));
    await activations(4);
  });

  it("answers the dependency the same with a new module runner", async () => {
    state.dependencySeen = undefined;
    const before = state.events.length;
    writeFileSync(path.join(fixture.folder, SIGNAL_FILE), "reconfigure 1\n{}");
    await waitFor({
      condition: () => state.events.length > before && state.events.at(-1) === "activate 4",
      description: "the restart"
    });
    assert.equal(state.dependencySeen, state.vscodeSeen);
  });
});
