import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isRestart, restart, restartOf, RestartReason, SWAP } from "#runtime/host/changes/plan.cjs";
import { addPending, settlePending } from "#runtime/host/guard/takeover.cjs";

type Ledger = Parameters<typeof addPending>[0]["ledger"];

function ledger(overrides: Partial<Ledger> = {}) {
  const held: Ledger = {
    registrations: new Set(),
    recorded: new WeakMap(),
    end: undefined,
    expected: [],
    pending: new Set(),
    isRestartPending: false,
    seenSignal: undefined,
    notice: undefined,
    ...overrides
  };
  return held;
}

describe("a restart asked as the boolean or as the enum", () => {
  it("reads the boolean of an earlier signal as a restart for a reason, and false as a swap", () => {
    assert.deepEqual(restartOf({ isRestartNeeded: true }), restart(RestartReason.REQUESTED));
    assert.deepEqual(restartOf({ isRestartNeeded: false }), SWAP);
    assert.deepEqual(restartOf(true), restart(RestartReason.REQUESTED));
    assert.deepEqual(restartOf(undefined), SWAP);
  });

  it("prefers the enum, with its reason", () => {
    const asked = restart(RestartReason.OPTIONS_CHANGED);
    assert.deepEqual(
      restartOf({
        restart: asked,
        isRestartNeeded: false
      }),
      asked
    );
  });

  it("hands on both forms, so a session of either version reads it", () => {
    const held = ledger();
    const handed = addPending({
      ledger: held,
      change: {
        modules: ["a.cjs"],
        isRestartNeeded: true
      }
    });
    assert.equal(handed.isRestartNeeded, true);
    assert.ok(handed.restart && isRestart(handed.restart));
    assert.deepEqual(handed.modules, ["a.cjs"]);

    const next = addPending({
      ledger: held,
      change: {
        modules: ["b.cjs"],
        restart: SWAP
      }
    });
    assert.deepEqual(next.modules, ["a.cjs", "b.cjs"]);
    assert.equal(next.isRestartNeeded, true, "a restart asked earlier stays until a takeover holds");
  });

  it("reads a ledger an earlier version of the runtime wrote with the boolean alone", () => {
    const next = addPending({
      ledger: ledger({ isRestartPending: true }),
      change: {
        modules: [],
        restart: SWAP
      }
    });
    assert.equal(next.isRestartNeeded, true);
  });

  it("settles to a swap and no boolean", () => {
    const held = ledger();
    addPending({
      ledger: held,
      change: {
        modules: ["a.cjs"],
        restart: restart(RestartReason.REQUESTED)
      }
    });
    settlePending(held);
    assert.equal(held.isRestartPending, false);
    assert.deepEqual(held.restart, SWAP);
    assert.equal(held.pending.size, 0);
  });
});
