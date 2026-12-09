import { appendFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { after, before } from "node:test";

import type * as loaderModule from "#runtime/loader.cjs";
import { ensureServerBinary } from "#shared/native/native-binary.ts";
import { ENTRYPOINTS_FOLDER, PAGE_ENTRY, RUNTIME_FOLDER, SIGNAL_FILE } from "#shared/protocol.ts";
import { HOST_VITE_FOLDER } from "#shared/vite/own-vite.ts";
import { createFixture, ORIGIN_GLOBAL, OUTPUT_CHANNEL_NAME, STATE_GLOBAL } from "#testing/runtime/loader-fixture.ts";
import type { FixtureState } from "#testing/runtime/loader-fixture.ts";
import { until as waitFor } from "#testing/runtime/relay/upstream-server.ts";

type Loader = ReturnType<typeof loaderModule.createLoader>;

/** The global scope by name, where the fixture's state and the loader's origin are published. */
export { waitFor };
export const globals: Record<string, unknown> = globalThis;
/**
 * Between two edits of one file. A watcher may take two quick changes of a file for one; this test edits faster than any person, so it leaves that window, with room for the event latency.
 */
const SAME_FILE_EDIT_GAP_MILLISECONDS = 200;

/**
 * An installed copy of the runtime over a sample extension, activated before the scenarios of the file and deactivated
 * after them. Each scenario file gets its own, so none depends on what another left behind.
 */
export function setUpLoader() {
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

  return {
    fixture,
    state,
    secrets,
    context,
    output,
    outputMark: () => outputMark,
    eventMark: () => eventMark,
    edit,
    replaceRuntime,
    sinceLastStep,
    deactivate: () => extension.deactivate()
  };
}
