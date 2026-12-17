import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { leafSource } from "#testing/runtime/loader-fixture.ts";

import { setUpLoader, waitFor } from "./harness.ts";

describe("work in flight when an edit swaps the code", defineTests);

function defineTests() {
  const { state, edit } = setUpLoader();

  it("carries on into what the new code exports once the wait is over", async () => {
    const gate = Promise.withResolvers<void>();
    state.gate = gate.promise;
    // Started by generation 1, and waiting as a request does for its response
    const running = state.commands["thread.play"]?.();
    await edit({
      name: "leaf.ts",
      content: leafSource({ version: 2 })
    });
    await waitFor({
      condition: () => state.events.includes("activate 2"),
      description: "generation 2"
    });
    gate.resolve();
    await running;
    // The command is generation 1's closure, but what it reads from another module is what runs now
    assert.equal(state.played, 2);
  });
}

describe("a burst of edits", defineBurstTests);

function defineBurstTests() {
  const { state, edit } = setUpLoader();

  it("applies each generation once, in the order the edits were made, and ends on the last", async () => {
    const versions = [2, 3, 4];
    for (const version of versions) {
      await edit({
        name: "leaf.ts",
        content: leafSource({ version })
      });
    }

    await waitFor({
      condition: () => state.events.includes("activate 4"),
      description: "the last generation"
    });
    const activations = state.events.filter(event => event.startsWith("activate "));
    // A batch may take two edits as one, but never runs one twice or out of order
    assert.deepEqual(activations, [...new Set(activations)]);
    assert.deepEqual(activations, [...activations].sort());
    assert.equal(activations.at(-1), "activate 4");
    const stops = state.events.filter(event => event.startsWith("deactivate "));
    assert.equal(stops.length, activations.length - 1);
  });
}
