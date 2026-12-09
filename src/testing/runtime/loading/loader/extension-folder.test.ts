import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { before, describe, it } from "node:test";
import { setTimeout } from "node:timers/promises";

import { ASSETS_FILE, HOT_FOLDER, PLAN_FILE } from "#runtime/companions/files.cjs";
import { ORIGIN_GLOBAL } from "#testing/runtime/loader-fixture.ts";

import { globals, setUpLoader, waitFor } from "./harness.ts";

/** Longer than the loader takes to see an announcement and restart. */
const ANNOUNCE_WAIT_MILLISECONDS = 1_500;

describe("the extension's folder and plan drive the entrypoints", defineTests);

function defineTests() {
  const { fixture, state, eventMark, deactivate, sinceLastStep } = setUpLoader();

  before(() => {
    // What the start said
    sinceLastStep();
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
      condition: () => state.events.length === eventMark() + 3,
      description: "the restart"
    });
    assert.deepEqual(sinceLastStep().events, ["deactivate 1", "dispose 1", "activate 1"]);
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
      condition: () => state.events.length === eventMark() + 2,
      description: "the stop"
    });
    assert.deepEqual(sinceLastStep().events, ["deactivate 1", "dispose 1"]);
    writePlan();
    await waitFor({
      condition: () => state.events.length === eventMark() + 1,
      description: "the start"
    });
    assert.deepEqual(sinceLastStep().events, ["activate 1"]);
  });

  it("stops the running generation and clears the origin on deactivate", async () => {
    await deactivate();
    assert.deepEqual(sinceLastStep().events, ["deactivate 1", "dispose 1"]);
    assert.equal(globals[ORIGIN_GLOBAL], undefined);
  });
}
