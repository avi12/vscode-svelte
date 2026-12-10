import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, it } from "node:test";

import type * as generationsModule from "#runtime/host/generations.ts";
import { Reason } from "#runtime/host/state/result.ts";
import {
  adoptSwapperState,
  createSwapperState,
  EditStatus,
  EntryStatus,
  failedEdits,
  failedNames
} from "#runtime/host/state/states.ts";
import type { LegacySwapperState } from "#runtime/host/state/states.ts";
import type * as swapperModule from "#runtime/host/swapper.ts";
import { createGenerationClock } from "#runtime/relay/generation-clock.ts";
import { fakeOf } from "#testing/runtime/fake-of.ts";

const load = createRequire(import.meta.url);
const { createGenerations }: typeof generationsModule = load("#runtime/host/generations.ts");
const { createSwapper }: typeof swapperModule = load("#runtime/host/swapper.ts");

const MAIN = {
  name: "main",
  file: path.resolve("/ext/main.ts")
};

interface Definition {
  kind: "extension";
  activate: () => unknown;
  deactivate?: () => unknown;
}

function define(parts: Partial<Definition> = {}) {
  return {
    default: {
      kind: "extension",
      activate: () => undefined,
      ...parts
    }
  };
}

/** The generations over a VS Code with nothing in it. */
function setUp() {
  const messages: string[] = [];
  const context = JSON.parse("{}");
  context.subscriptions = [];
  const clock = createGenerationClock();
  const generations = createGenerations({
    context,
    clock,
    live: {
      api: fakeOf({}),
      wrapContext: () => context,
      runInScope: ({ task }) => task(),
      disposeGeneration: () => [],
      adoptViews: async () => []
    },
    log: message => messages.push(message)
  });
  return {
    generations,
    messages,
    clock,
    context
  };
}

describe("generations answer with results", () => {
  it("a switch that activates answers its generation", async () => {
    const { generations } = setUp();
    const switched = await generations.switchTo({
      entrypoint: MAIN,
      exported: define()
    });
    assert.equal(switched.ok, true);
  });

  it("a switch whose activate throws says why, and that the previous version runs again", async () => {
    const { generations, messages } = setUp();
    await generations.switchTo({
      entrypoint: MAIN,
      exported: define()
    });
    const switched = await generations.switchTo({
      entrypoint: MAIN,
      exported: define({
        activate() {
          throw new Error("boom");
        }
      })
    });
    assert.equal(switched.ok, false);
    assert.ok(!switched.ok);
    assert.equal(switched.error.kind, Reason.ACTIVATE_FAILED);
    assert.equal(switched.error.message, "boom");
    assert.equal(switched.error.isRestored, true);
    assert.deepEqual(generations.names(), ["main"]);
    assert.ok(messages.some(message => message.includes("keeping the previous version")));
  });

  it("a first activation that throws leaves nothing running and is not restored", async () => {
    const { generations } = setUp();
    const switched = await generations.switchTo({
      entrypoint: MAIN,
      exported: define({
        activate() {
          throw new Error("never ran");
        }
      })
    });
    assert.ok(!switched.ok);
    assert.equal(switched.error.isRestored, false);
    assert.deepEqual(generations.names(), []);
  });

  it("a stop of what does not run says so, and a stop whose deactivate throws still ends it", async () => {
    const { generations } = setUp();
    const missing = await generations.stop("main");
    assert.ok(!missing.ok);
    assert.equal(missing.error.kind, Reason.NOT_RUNNING);

    await generations.switchTo({
      entrypoint: MAIN,
      exported: define({
        deactivate() {
          throw new Error("late");
        }
      })
    });
    const stopped = await generations.stop("main");
    assert.ok(!stopped.ok);
    assert.equal(stopped.error.kind, Reason.DEACTIVATE_FAILED);
    assert.deepEqual(generations.names(), []);
  });

  it("an entrypoint an earlier version of the runtime started is taken over as running", () => {
    const entry = {
      file: MAIN.file,
      generation: 1,
      exported: undefined,
      definition: undefined,
      subscriptions: [],
      returned: undefined,
      phase: undefined
    };
    const state: NonNullable<Parameters<typeof createGenerations>[0]["state"]> = {
      running: new Map([["main", entry]]),
      reported: new Set<string>()
    };
    const { context } = setUp();
    const next = createGenerations({
      context,
      live: {
        api: fakeOf({}),
        wrapContext: () => context,
        runInScope: ({ task }) => task(),
        disposeGeneration: () => [],
        adoptViews: async () => []
      },
      log() {},
      state
    });
    assert.deepEqual(next.names(), ["main"]);
    assert.equal(state.running.get("main")?.phase, "running");
  });
});

describe("the swapper keeps a table of its entrypoints", () => {
  function createRig(state?: Parameters<typeof createSwapper>[0]["state"]) {
    const { generations, clock, messages } = setUp();
    const sources = new Map<string, unknown>([[MAIN.file, define()]]);
    const modules = new Map<
      string,
      {
        id: string;
        file: string;
        importers: Set<string>;
      }
    >();
    const swapper = createSwapper({
      runner: () => ({
        evaluatedModules: {
          idToModuleMap: modules,
          getModuleById: id => modules.get(id),
          invalidateModule() {}
        },
        async import(file: string) {
          const source = sources.get(file);
          if (source instanceof Error) {
            throw source;
          }

          return source;
        }
      }),
      async replaceRunner() {},
      generations,
      clock,
      runInScope: ({ task }) => task(),
      log: message => messages.push(message),
      root: "/ext",
      discover: () => [{ ...MAIN }],
      ...(state && {
        state
      })
    });
    return {
      swapper,
      sources,
      modules,
      generations
    };
  }

  it("marks a started entrypoint running", async () => {
    const state = createSwapperState();
    const { swapper } = createRig(state);
    await swapper.start();
    assert.equal(state.entries.get("main"), EntryStatus.RUNNING);
  });

  it("marks one whose module fails to load failed, with the edit behind it, and clears both once it loads", async () => {
    const state = createSwapperState();
    const { swapper, sources, modules } = createRig(state);
    modules.set("main-id", {
      id: "main-id",
      file: MAIN.file,
      importers: new Set()
    });
    await swapper.start();

    sources.set(MAIN.file, new Error("syntax"));
    await swapper.record(["main-id"]);
    assert.deepEqual(failedNames(state), ["main"]);
    assert.deepEqual(failedEdits(state), ["main-id"]);
    assert.equal(state.edits.get("main-id"), EditStatus.FAILED);

    sources.set(MAIN.file, define());
    await swapper.record(["main-id"]);
    assert.deepEqual(failedNames(state), []);
    assert.deepEqual(failedEdits(state), []);
    assert.equal(state.entries.get("main"), EntryStatus.RUNNING);
  });

  it("takes over the sets an earlier version of the runtime left", () => {
    const legacy: LegacySwapperState = {
      editedIds: new Set<string>(),
      failedNames: new Set(["main"]),
      failedIds: new Set(["main-id"]),
      isReconfigureNeeded: false
    };
    createRig(legacy);
    assert.deepEqual(failedNames(adoptSwapperState(legacy)), ["main"]);
    assert.deepEqual(failedEdits(adoptSwapperState(legacy)), ["main-id"]);
  });
});
