import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { after, before, describe, it } from "node:test";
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
/** Beyond chokidar's 50 ms window, in which it drops a second change to a file. */
const SAME_FILE_EDIT_GAP_MILLISECONDS = 200;

/**
 * An entrypoint that records its lifecycle, registers `<name>` and, when that command or `provider` runs, registers
 * another one.
 */
function entrypoint({ name, imports, version = 1 }: { name: string; imports: string; version?: number }) {
  return `import * as vscode from "vscode";
import { value } from "${imports}";
import { register } from "../lib/register.ts";
const state = Reflect.get(globalThis, "${STATE_GLOBAL}");
export default {
  kind: "extension",
  activate(context: { subscriptions: unknown[] }) {
    state.events.push(\`activate ${name} ${version} \${value}\`);
    vscode.commands.registerCommand("${name}", () => vscode.commands.registerCommand("${name}.fromCallback", () => {}));
    state.providers ??= {};
    state.providers.${name} = { provide: () => register("${name}.fromProvider") };
    return { ${name}Version: ${version} };
  },
  deactivate() {
    state.events.push("deactivate ${name}");
  }
};
`;
}

function valueModule(value: number) {
  return `export const value = ${value};\n`;
}

async function waitFor(condition: () => boolean) {
  const deadline = performance.now() + WAIT_MILLISECONDS;
  while (!condition()) {
    if (performance.now() > deadline) {
      throw new Error(`Timed out waiting for ${condition}`);
    }

    await setTimeout(POLL_MILLISECONDS);
  }
}

describe("entrypoints", () => {
  const fixture = createFixture();
  const state: FixtureState & { providers?: Record<string, { provide(): void }> } = {
    events: [],
    evaluations: {},
    output: {},
    vscodeSeen: undefined,
    dependencySeen: undefined,
    secretsSeen: undefined,
    commands: {},
    originSeen: undefined
  };
  const context = { subscriptions: new Array<{ dispose(): void }>() };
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
  let exported: Record<string, unknown> = {};
  let eventMark = 0;

  function entry(name: string) {
    return path.join(fixture.folder, ENTRYPOINTS_FOLDER, `${name}.ts`);
  }
  async function edit({ file, content }: { file: string; content: string }) {
    await setTimeout(SAME_FILE_EDIT_GAP_MILLISECONDS);
    writeFileSync(file, content);
  }
  async function eventsUntil(last: string) {
    await waitFor(() => state.events.slice(eventMark).includes(last));
    // Whatever else the same edit restarts runs in the same batch
    await setTimeout(SAME_FILE_EDIT_GAP_MILLISECONDS);
    const events = state.events.slice(eventMark);
    eventMark = state.events.length;
    return events;
  }
  function commandNames() {
    return Object.keys(state.commands).sort();
  }

  before(async () => {
    globals[STATE_GLOBAL] = state;
    rmSync(entry("main"));
    writeFileSync(
      fixture.source("register.ts"),
      'import * as vscode from "vscode";\nexport function register(id: string) {\n  vscode.commands.registerCommand(id, () => {});\n}\n'
    );
    writeFileSync(fixture.source("shared.ts"), valueModule(1));
    writeFileSync(fixture.source("own.ts"), 'export { value } from "./shared.ts";\n');
    writeFileSync(
      entry("alpha"),
      entrypoint({
        name: "alpha",
        imports: "../lib/own.ts"
      })
    );
    writeFileSync(
      entry("beta"),
      entrypoint({
        name: "beta",
        imports: "../lib/shared.ts"
      })
    );
    writeFileSync(entry("broken"), 'throw new Error("broken on load");\n');
    exported = Object(await extension.activate(fakeOf(context)));
  });

  after(async () => {
    await extension.deactivate();
    rmSync(fixture.folder, {
      recursive: true,
      force: true
    });
    delete globals[STATE_GLOBAL];
  });

  it("starts every entrypoint, whatever another one throws, and merges their exports", async () => {
    assert.deepEqual(await eventsUntil("activate beta 1 1"), ["activate alpha 1 1", "activate beta 1 1"]);
    assert.deepEqual(commandNames(), ["alpha", "beta"]);
    // Spread: assert compares a proxy's target, not what it forwards to
    assert.deepEqual(
      { ...exported },
      {
        alphaVersion: 1,
        betaVersion: 1
      }
    );
  });

  it("restarts only the edited entrypoint, disposing what it registered later too", async () => {
    // As VS Code calls them, outside any entrypoint's activation
    state.commands["alpha"]?.();
    state.commands["beta"]?.();
    state.providers?.["alpha"]?.provide();
    assert.deepEqual(commandNames(), [
      "alpha",
      "alpha.fromCallback",
      "alpha.fromProvider",
      "beta",
      "beta.fromCallback"
    ]);

    await edit({
      file: entry("alpha"),
      content: entrypoint({
        name: "alpha",
        imports: "../lib/own.ts",
        version: 2
      })
    });
    assert.deepEqual(await eventsUntil("activate alpha 2 1"), ["deactivate alpha", "activate alpha 2 1"]);
    assert.deepEqual(commandNames(), ["alpha", "beta", "beta.fromCallback"]);
    assert.equal(exported["alphaVersion"], 2);
  });

  it("restarts every entrypoint that imports an edited shared module", async () => {
    await edit({
      file: fixture.source("shared.ts"),
      content: valueModule(2)
    });
    assert.deepEqual(await eventsUntil("activate beta 1 2"), [
      "deactivate alpha",
      "activate alpha 2 2",
      "deactivate beta",
      "activate beta 1 2"
    ]);
  });

  it("starts an added entrypoint and stops a removed one, leaving the others running", async () => {
    await edit({
      file: entry("gamma"),
      content: entrypoint({
        name: "gamma",
        imports: "../lib/shared.ts"
      })
    });
    assert.deepEqual(await eventsUntil("activate gamma 1 2"), ["activate gamma 1 2"]);

    rmSync(entry("gamma"));
    assert.deepEqual(await eventsUntil("deactivate gamma"), ["deactivate gamma"]);
    assert.deepEqual(commandNames(), ["alpha", "beta"]);
    assert.equal(exported["gammaVersion"], undefined);
  });

  it("starts a broken entrypoint once it is fixed", async () => {
    await edit({
      file: entry("broken"),
      content: entrypoint({
        name: "broken",
        imports: "../lib/shared.ts"
      })
    });
    assert.deepEqual(await eventsUntil("activate broken 1 2"), ["activate broken 1 2"]);
  });
});
