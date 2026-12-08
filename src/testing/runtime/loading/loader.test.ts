import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { setTimeout } from "node:timers/promises";

import { ASSETS_FILE, HOT_FOLDER, PLAN_FILE } from "#runtime/companions/files.cjs";
import type * as loaderModule from "#runtime/loader.cjs";
import { ensureServerBinary } from "#shared/native/native-binary.ts";
import { ENTRYPOINTS_FOLDER, PAGE_ENTRY, RUNTIME_FOLDER, SIGNAL_FILE } from "#shared/protocol.ts";
import { HOST_VITE_FOLDER } from "#shared/vite/own-vite.ts";
import {
  countingModule,
  createFixture,
  leafSource,
  ORIGIN_GLOBAL,
  OUTPUT_CHANNEL_NAME,
  STATE_GLOBAL
} from "#testing/runtime/loader-fixture.ts";
import type { FixtureState } from "#testing/runtime/loader-fixture.ts";

type Loader = ReturnType<typeof loaderModule.createLoader>;

/** The global scope by name, where the fixture's state and the loader's origin are published. */
const globals: Record<string, unknown> = globalThis;
const POLL_MILLISECONDS = 25;
const WAIT_MILLISECONDS = 15_000;
/**
 * Between two edits of one file. A watcher may take two quick changes of a file for one; this test edits faster than any person, so it leaves that window, with room for the event latency.
 */
const SAME_FILE_EDIT_GAP_MILLISECONDS = 200;
/** Longer than the loader takes to see an announcement and restart. */
const ANNOUNCE_WAIT_MILLISECONDS = 1_500;
const SWAPPED_LEAF = /^Swapped 3 modules \(entrypoints\/main\.ts, lib\/extension\.ts, lib\/leaf\.ts\) in \d+ ms$/;

/** Resolves once `condition` holds; fails with `description` when it doesn't within the wait. */
async function waitFor({ condition, description }: { condition: () => boolean; description: string }) {
  const deadline = performance.now() + WAIT_MILLISECONDS;
  while (!condition()) {
    if (performance.now() > deadline) {
      throw new Error(`Timed out waiting for ${description}`);
    }

    await setTimeout(POLL_MILLISECONDS);
  }
}

describe("loader", defineLoaderTests);

function defineLoaderTests() {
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
  const secrets = { onDidChange: () => ({ dispose() {} }) };
  const context = {
    extensionPath: fixture.folder,
    subscriptions: new Array<{ dispose(): void }>(),
    secrets
  } satisfies Parameters<Loader["activate"]>[0] & {
    secrets: unknown;
    extensionPath: string;
  };
  const { createLoader }: typeof loaderModule = createRequire(import.meta.url)(
    path.join(fixture.folder, RUNTIME_FOLDER, "loader.cjs")
  );
  let extension: Loader;
  let eventMark = 0;
  let outputMark = 0;

  /** When each source file was last written. */
  const lastEditedAt = new Map<string, number>();

  function output() {
    return state.output[OUTPUT_CHANNEL_NAME] ?? [];
  }
  async function edit({ name, content }: { name: string; content: string }) {
    const editedAt = lastEditedAt.get(name) ?? -Infinity;
    await waitFor({
      condition: () => performance.now() - editedAt >= SAME_FILE_EDIT_GAP_MILLISECONDS,
      description: "the watcher to take another change"
    });
    writeFileSync(fixture.source(name), content);
    lastEditedAt.set(name, performance.now());
  }
  /** Edits the installed runtime's `modules` and signals the change, as `dev` does. */
  async function replaceRuntime({ modules, signal }: { modules: string[]; signal: number }) {
    for (const name of modules) {
      appendFileSync(
        path.join(fixture.folder, RUNTIME_FOLDER, name),
        `\nglobalThis["replaced ${name}"] = ${signal};\n`
      );
    }
    const change = {
      modules,
      isRestartNeeded: false
    };
    writeFileSync(path.join(fixture.folder, SIGNAL_FILE), `replace ${signal}\n{}\n${JSON.stringify(change)}`);
    await waitFor({
      condition: () => modules.every(name => globals[`replaced ${name}`] === signal),
      description: "the changed modules"
    });
  }
  /** Events and output lines since the previous step. */
  function sinceLastStep() {
    const step = {
      events: state.events.slice(eventMark),
      output: output().slice(outputMark)
    };
    eventMark = state.events.length;
    outputMark = output().length;
    return step;
  }

  before(async () => {
    globals[STATE_GLOBAL] = state;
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

  it("activates the entry, its imports once each, with the live API for vscode", () => {
    const step = sinceLastStep();
    assert.deepEqual(step.events, ["activate 1"]);
    assert.deepEqual(state.evaluations, {
      entry: 1,
      leaf: 1,
      other: 1,
      unused: 0
    });
    assert.ok(state.vscodeSeen, "the host module got no vscode.window");
    assert.match(step.output.at(-1) ?? "", /^Started main in \d+ ms$/);
    assert.equal(state.originSeen, "http://localhost:5173");
    // Not shared with the host's other extensions, which have their own pages
    assert.equal(globals[ORIGIN_GLOBAL], undefined);
  });

  it("gives a dependency's require the live API, and activate a tracked context", () => {
    assert.equal(state.dependencySeen, state.vscodeSeen);
    assert.ok(state.secretsSeen);
    assert.notEqual(state.secretsSeen, secrets);
  });

  it("re-evaluates only an edited module and its importers, stopping the old generation first", async () => {
    await edit({
      name: "leaf.ts",
      content: leafSource({ version: 2 })
    });
    await waitFor({
      condition: () => state.events.includes("activate 2"),
      description: "generation 2"
    });
    const step = sinceLastStep();
    assert.deepEqual(step.events, ["deactivate 1", "dispose 1", "activate 2"]);
    assert.deepEqual(state.evaluations, {
      entry: 2,
      leaf: 2,
      other: 1,
      unused: 0
    });
    assert.match(step.output.at(-1) ?? "", SWAPPED_LEAF);
  });

  it("keeps the running generation when an edit doesn't compile, and logs why", async () => {
    await edit({
      name: "leaf.ts",
      content: "export const version = ;\n"
    });
    await waitFor({
      condition: () =>
        output()
          .slice(outputMark)
          .some(line => line.startsWith("Kept the running version")),
      description: "the failure"
    });
    const step = sinceLastStep();
    assert.deepEqual(step.events, []);
    assert.deepEqual(state.evaluations, {
      entry: 2,
      leaf: 2,
      other: 1,
      unused: 0
    });
  });

  it("swaps once the edit is fixed", async () => {
    await edit({
      name: "leaf.ts",
      content: leafSource({
        version: 3,
        shouldThrowOnDeactivate: true
      })
    });
    await waitFor({
      condition: () => state.events.includes("activate 3"),
      description: "generation 3"
    });
    const step = sinceLastStep();
    assert.deepEqual(step.events, ["deactivate 2", "dispose 2", "activate 3"]);
    assert.deepEqual(state.evaluations, {
      entry: 3,
      leaf: 3,
      other: 1,
      unused: 0
    });
    assert.match(step.output.at(-1) ?? "", SWAPPED_LEAF);
  });

  it("still disposes subscriptions and activates the next generation when deactivate throws", async () => {
    await edit({
      name: "leaf.ts",
      content: leafSource({ version: 4 })
    });
    await waitFor({
      condition: () => state.events.includes("activate 4"),
      description: "generation 4"
    });
    const step = sinceLastStep();
    assert.deepEqual(step.events, ["deactivate 3", "dispose 3", "activate 4"]);
    assert.ok(step.output.some(line => line.startsWith("deactivate() of main threw") && line.includes("deactivate 3")));
    assert.equal(context.subscriptions.length, 0);
  });

  it("ignores an edit to a file no host module imports", async () => {
    await edit({
      name: "unused.ts",
      content: countingModule({
        name: "unused",
        exports: "export const edited = true;"
      })
    });
    // A later edit the host does import: had the first one swapped, its swap would show up before this one's
    await edit({
      name: "leaf.ts",
      content: leafSource({ version: 5 })
    });
    await waitFor({
      condition: () => state.events.includes("activate 5"),
      description: "generation 5"
    });
    const step = sinceLastStep();
    assert.deepEqual(step.events, ["deactivate 4", "dispose 4", "activate 5"]);
    assert.deepEqual(state.evaluations, {
      entry: 5,
      leaf: 5,
      other: 1,
      unused: 0
    });
    assert.deepEqual(step.output.filter(line => line.startsWith("Swapped")).length, 1);
  });

  it("brings the previous generation back when the next one's activate throws", async () => {
    await edit({
      name: "leaf.ts",
      content: leafSource({
        version: 6,
        shouldThrowOnActivate: true
      })
    });
    await waitFor({
      condition: () => state.events.includes("activate 6") && state.events.at(-1) === "activate 5",
      description: "the restore"
    });
    const step = sinceLastStep();
    assert.deepEqual(step.events, [
      "deactivate 5",
      "dispose 5",
      "activate 6",
      "deactivate 6",
      "dispose 6",
      "activate 5"
    ]);
    assert.ok(
      step.output.some(line => line.startsWith("activate() of main threw") && line.includes("activate 6 other"))
    );
    assert.equal(context.subscriptions.length, 0);
  });

  it("takes over changed runtime modules, the live ones too, with the entrypoints left running", async () => {
    await replaceRuntime({
      modules: ["host/swapper.cjs", "relay/relay.cjs", "live/views.cjs", "live-api.cjs", "relay/generation-clock.cjs"],
      signal: 1
    });
    assert.deepEqual(sinceLastStep().events, []);
    await edit({
      name: "leaf.ts",
      content: leafSource({ version: 7 })
    });
    await waitFor({
      condition: () => state.events.includes("activate 7"),
      description: "generation 7"
    });
    assert.deepEqual(sinceLastStep().events, ["deactivate 5", "dispose 5", "activate 7"]);
  });

  it("stops what it was handed when the changed runtime cannot take it over", async () => {
    const runtime = path.join(fixture.folder, RUNTIME_FOLDER, "live-api.cjs");
    const working = readFileSync(runtime, "utf8");
    appendFileSync(
      runtime,
      `
module.exports.createLiveApi = () => { throw new Error("broken runtime"); };
`
    );
    const change = {
      modules: ["live-api.cjs"],
      isRestartNeeded: false
    };
    writeFileSync(
      path.join(fixture.folder, SIGNAL_FILE),
      `replace 10
{}
${JSON.stringify(change)}`
    );
    await waitFor({
      condition: () => state.events.slice(eventMark).includes("activate 7"),
      description: "the previous runtime to start again"
    });
    assert.deepEqual(sinceLastStep().events, ["deactivate 7", "dispose 7", "activate 7"]);
    writeFileSync(runtime, working);
  });

  it("starts the entrypoints anew when what they hold changes", async () => {
    await replaceRuntime({
      modules: ["swap/kernel.cjs"],
      signal: 2
    });
    await waitFor({
      condition: () => state.events.length === eventMark + 3,
      description: "the restart"
    });
    assert.deepEqual(sinceLastStep().events, ["deactivate 7", "dispose 7", "activate 7"]);
  });

  it("restarts only what names a file of the extension's folder that was copied in", async () => {
    const folder = path.join(fixture.folder, HOT_FOLDER);
    mkdirSync(folder, { recursive: true });
    function announce(files: string[]) {
      writeFileSync(
        path.join(folder, ASSETS_FILE),
        JSON.stringify({
          at: performance.now(),
          files
        })
      );
    }
    announce(["leaf.ts"]);
    await waitFor({
      condition: () => state.events.length === eventMark + 3,
      description: "the restart"
    });
    assert.deepEqual(sinceLastStep().events, ["deactivate 7", "dispose 7", "activate 7"]);
    announce(["unnamed.png"]);
    await setTimeout(ANNOUNCE_WAIT_MILLISECONDS);
    assert.deepEqual(sinceLastStep().events, []);
  });

  it("stops the code once the plan hands over to a successor, and starts it again without one", async () => {
    const file = path.join(fixture.folder, HOT_FOLDER, PLAN_FILE);
    function writePlan(successor?: object) {
      const plan = {
        prefix: "me.sample-hot-",
        overlapping: [],
        contributes: {},
        extensions: [],
        successor
      };
      writeFileSync(file, JSON.stringify(plan));
    }
    writePlan({ id: "me.renamed" });
    await waitFor({
      condition: () => state.events.length === eventMark + 2,
      description: "the stop"
    });
    assert.deepEqual(sinceLastStep().events, ["deactivate 7", "dispose 7"]);
    writePlan();
    await waitFor({
      condition: () => state.events.length === eventMark + 1,
      description: "the start"
    });
    assert.deepEqual(sinceLastStep().events, ["activate 7"]);
  });

  it("stops the running generation and clears the origin on deactivate", async () => {
    await extension.deactivate();
    assert.deepEqual(sinceLastStep().events, ["deactivate 7", "dispose 7"]);
    assert.equal(globals[ORIGIN_GLOBAL], undefined);
  });
}
