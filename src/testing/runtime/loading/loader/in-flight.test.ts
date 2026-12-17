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
