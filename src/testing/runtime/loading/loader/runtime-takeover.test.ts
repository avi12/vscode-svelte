import assert from "node:assert/strict";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { before, describe, it } from "node:test";

import { RUNTIME_FOLDER, SIGNAL_FILE } from "#shared/protocol.ts";
import { leafSource } from "#testing/runtime/loader-fixture.ts";

import { setUpLoader, waitFor } from "./harness.ts";

describe("a changed runtime takes over the running entrypoints", defineTests);

function defineTests() {
  const { state, fixture, eventMark, edit, replaceRuntime, sinceLastStep } = setUpLoader();

  before(() => {
    // What the start said
    sinceLastStep();
  });

  it("takes over changed runtime modules, the live ones too, with the entrypoints left running", async () => {
    await replaceRuntime({
      modules: [
        "host/swapper.cjs",
        "relay/relay.cjs",
        "live/surfaces/views.cjs",
        "live-api.cjs",
        "relay/generation-clock.cjs"
      ],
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
    assert.deepEqual(sinceLastStep().events, ["deactivate 1", "dispose 1", "activate 7"]);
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
      condition: () => state.events.slice(eventMark()).includes("activate 7"),
      description: "the previous runtime to start again"
    });
    assert.deepEqual(sinceLastStep().events, ["deactivate 7", "dispose 7", "activate 7"]);
    writeFileSync(runtime, working);
  });

  it("starts the entrypoints anew when what they hold changes", async () => {
    await replaceRuntime({
      modules: ["swap/store-data.cjs"],
      signal: 2
    });
    await waitFor({
      condition: () => state.events.length === eventMark() + 3,
      description: "the restart"
    });
    assert.deepEqual(sinceLastStep().events, ["deactivate 7", "dispose 7", "activate 7"]);
  });
}
