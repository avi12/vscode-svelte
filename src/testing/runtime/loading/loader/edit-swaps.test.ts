import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { countingModule, leafSource, ORIGIN_GLOBAL } from "#testing/runtime/loader-fixture.ts";

import { globals, setUpLoader, waitFor } from "./harness.ts";

const APPLIED_LEAF =
  /^applied host: 3 modules \(entrypoints\/main\.ts, lib\/extension\.ts, lib\/leaf\.ts\) \(\d+ ms\)$/;
const SWAPPED_LEAF = /^Swapped 3 modules \(entrypoints\/main\.ts, lib\/extension\.ts, lib\/leaf\.ts\) in \d+ ms$/;

describe("an edit swaps the entrypoint's generation", defineTests);

function defineTests() {
  const { state, secrets, context, output, outputMark, edit, sinceLastStep } = setUpLoader();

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
    assert.match(step.output.at(-2) ?? "", SWAPPED_LEAF);
    assert.match(step.output.at(-1) ?? "", APPLIED_LEAF);
  });

  it("keeps the running generation when an edit doesn't compile, and logs why", async () => {
    await edit({
      name: "leaf.ts",
      content: "export const version = ;\n"
    });
    await waitFor({
      condition: () =>
        output()
          .slice(outputMark())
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
    assert.match(step.output.at(-2) ?? "", SWAPPED_LEAF);
    assert.match(step.output.at(-1) ?? "", APPLIED_LEAF);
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
}
