import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { advance, MOVES, Phase } from "#runtime/live/generation/disposables.ts";
import { createHandles } from "#runtime/live/handles/registry.ts";
import { createGenerationClock } from "#runtime/relay/generation-clock.ts";
import { createStore } from "#runtime/swap/kernel.ts";

const PHASES = Object.values(Phase);

describe("handle phases", () => {
  for (const from of PHASES) {
    for (const to of PHASES) {
      const isLegal = MOVES[from].includes(to);
      it(`${isLegal ? "allows" : "refuses"} ${from} to ${to}`, () => {
        const handle = { phase: from };
        const outcome = advance({
          handle,
          to
        });
        assert.equal(outcome.ok, isLegal);
        assert.equal(handle.phase, isLegal ? to : from);
      });
    }
  }

  it("treats a handle noted before phases existed as live", () => {
    const handle = {};
    assert.equal(
      advance({
        handle,
        to: Phase.DISPOSING
      }).ok,
      true
    );
  });

  it("cancels a handle once even when its cancel ends the others again", () => {
    const store = createStore();
    const handles = createHandles({
      store,
      clock: createGenerationClock(store),
      currentScope: () => undefined,
      resetContext: () => undefined
    });
    let cancelled = 0;
    handles.own({
      handle: "first",
      cancel() {
        cancelled += 1;
        handles.dispose();
      }
    });
    handles.dispose();
    assert.equal(cancelled, 1);
  });
});
