import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { setTimeout } from "node:timers/promises";

import type * as loaderModule from "#runtime/loader.ts";
import { ensureServerBinary } from "#shared/native/native-binary.ts";
import { ENTRYPOINTS_FOLDER, PAGE_ENTRY, RUNTIME_FOLDER, SIGNAL_FILE } from "#shared/protocol.ts";
import { HOST_VITE_FOLDER } from "#shared/vite/own-vite.ts";
import {
  createFixture,
  ORIGIN_GLOBAL,
  OUTPUT_CHANNEL_NAME,
  PLAY_COMMAND,
  STATE_GLOBAL
} from "#testing/runtime/loader-fixture.ts";
import type { FixtureState } from "#testing/runtime/loader-fixture.ts";

type Loader = ReturnType<typeof loaderModule.createLoader>;

const globals: Record<string, unknown> = globalThis;
const POLL_MILLISECONDS = 25;
const WAIT_MILLISECONDS = 15_000;
const KEPT = /^Kept the previous runtime: .+; the next save retries$/;

async function waitFor({ condition, description }: { condition: () => boolean; description: string }) {
  const deadline = performance.now() + WAIT_MILLISECONDS;
  while (!condition()) {
    if (performance.now() > deadline) {
      throw new Error(`Timed out waiting for ${description}`);
    }

    await setTimeout(POLL_MILLISECONDS);
  }
}

describe("runtime guard", defineGuardTests);

function defineGuardTests() {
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
  const { createLoader }: typeof loaderModule = createRequire(import.meta.url)(
    path.join(fixture.folder, RUNTIME_FOLDER, "loader.cjs")
  );
  const loaders: Loader[] = [];
  const originals = new Map<string, string>();
  let signal = 0;
  let outputMark = 0;

  async function activate() {
    const loader = createLoader({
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
    loaders.push(loader);
    await loader.activate(context);
  }

  /** The output since the previous call. */
  function newOutput() {
    const lines = (state.output[OUTPUT_CHANNEL_NAME] ?? []).slice(outputMark);
    outputMark += lines.length;
    return lines;
  }

  function said(pattern: RegExp) {
    return (state.output[OUTPUT_CHANNEL_NAME] ?? []).slice(outputMark).some(line => pattern.test(line));
  }

  /** Saves runtime modules as `change` makes them, and signals it as `dev` does. */
  function save({ name, change, modules = [name] }: Save) {
    const file = path.join(fixture.folder, RUNTIME_FOLDER, name);
    const original = originals.get(name) ?? readFileSync(file, "utf8");
    originals.set(name, original);
    writeFileSync(file, change(original));
    signal += 1;
    const changed = {
      modules,
      isRestartNeeded: false
    };
    writeFileSync(path.join(fixture.folder, SIGNAL_FILE), `replace ${signal}\n{}\n${JSON.stringify(changed)}`);
  }

  async function saveBroken(broken: Save) {
    newOutput();
    save(broken);
    await waitFor({
      condition: () => said(KEPT),
      description: "the line that says the previous runtime stays"
    });
    // The previous one is fully registered again
    await waitFor({
      condition: () => PLAY_COMMAND in state.commands,
      description: "the command"
    });
    assert.equal(newOutput().filter(line => KEPT.test(line)).length, 1);
  }

  async function saveFixed(name: string) {
    newOutput();
    save({
      name,
      change: original => original
    });
    await waitFor({
      condition: () => said(/^Took over the changed loader runtime$|^Started main in/),
      description: "the fixed runtime to take over"
    });
    assert.ok(PLAY_COMMAND in state.commands);
    assert.ok(!newOutput().some(line => line.includes("already exists")));
  }

  before(async () => {
    globals[STATE_GLOBAL] = state;
    await activate();
  });

  after(async () => {
    for (const loader of loaders.reverse()) {
      await loader.deactivate();
    }
    rmSync(fixture.folder, {
      recursive: true,
      force: true
    });
    delete globals[STATE_GLOBAL];
  });

  it("leaves the running runtime untouched when a saved module does not parse", async () => {
    const events = state.events.length;
    await saveBroken({
      name: "host/swapper.cjs",
      change: original => original.slice(0, original.indexOf("function createSwapper") + 40)
    });
    assert.equal(state.events.length, events);
    await saveFixed("host/swapper.cjs");
  });

  it("leaves it untouched when a module is cut short where it still parses", async () => {
    const events = state.events.length;
    await saveBroken({
      name: "live/surfaces/views.cjs",
      change: () => `"use strict";\n`
    });
    assert.equal(state.events.length, events);
    await saveFixed("live/surfaces/views.cjs");
  });

  it("rolls back when the new runtime fails to start", async () => {
    await saveBroken({
      name: "live-api.cjs",
      change: original => `${original}\nmodule.exports.createLiveApi = () => { throw new Error("no start"); };\n`
    });
    await saveFixed("live-api.cjs");
  });

  it("rolls back when an entrypoint does not activate under the new runtime", async () => {
    await saveBroken({
      name: "entrypoints/lifecycle.cjs",
      change: original =>
        `${original}\nmodule.exports.activateEntrypoint = () => { throw new Error("no activation"); };\n`,
      // Held by the entrypoints too, so they start anew under it
      modules: ["entrypoints/lifecycle.cjs", "swap/kernel.cjs"]
    });
    await saveFixed("entrypoints/lifecycle.cjs");
  });

  it("clears the registrations of a generation that was lost, without a window reload", async () => {
    assert.ok(PLAY_COMMAND in state.commands);
    newOutput();
    // A second activation with the first still registered and out of reach
    await activate();
    assert.ok(PLAY_COMMAND in state.commands);
    assert.ok(!newOutput().some(line => line.includes("already exists")));
  });

  it("waits for the next save when nothing can start, then recovers", async () => {
    for (const loader of loaders.splice(0).reverse()) {
      await loader.deactivate();
    }
    const file = path.join(fixture.folder, RUNTIME_FOLDER, "live-api.cjs");
    const working = readFileSync(file, "utf8");
    originals.set("live-api.cjs", working);
    writeFileSync(file, `${working}\nmodule.exports.createLiveApi = () => { throw new Error("no start"); };\n`);
    // As a window that has just opened, which has loaded none of it
    const { cache } = createRequire(import.meta.url);
    for (const loaded of Object.keys(cache).filter(found => found.startsWith(fixture.folder))) {
      if (!loaded.endsWith("loader.cjs")) {
        delete cache[loaded];
      }
    }
    newOutput();
    await activate();
    assert.ok(said(/^Waiting for the next save/));
    assert.ok(!(PLAY_COMMAND in state.commands));
    await saveFixed("live-api.cjs");
  });
}

interface Save {
  name: string;
  change: (original: string) => string;
  modules?: string[];
}
