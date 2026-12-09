import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { Reason } from "#runtime/host/state/result.cjs";
import {
  adoptSwapperState,
  createSwapperState,
  EDIT_MOVES,
  EditStatus,
  ENTRY_MOVES,
  EntryStatus,
  failedEdits,
  failedNames,
  GENERATION_MOVES,
  GenerationPhase,
  isLegalPhase,
  moveEdit,
  moveEntry
} from "#runtime/host/state/states.cjs";

const PHASES = Object.values(GenerationPhase);
const STATUSES = Object.values(EntryStatus);
const EDITS = Object.values(EditStatus);

describe("generation phases", () => {
  for (const from of PHASES) {
    for (const to of PHASES) {
      const isLegal = GENERATION_MOVES[from].includes(to);
      it(`${from} -> ${to} is ${isLegal ? "legal" : "refused"}`, () => {
        assert.equal(
          isLegalPhase({
            from,
            to
          }),
          isLegal
        );
      });
    }
  }

  it("a generation begins by starting, and only so", () => {
    for (const to of PHASES) {
      assert.equal(
        isLegalPhase({
          from: undefined,
          to
        }),
        to === GenerationPhase.STARTING
      );
    }
  });

  it("a generation goes starting, running, stopping, retired", () => {
    const life = [GenerationPhase.STARTING, GenerationPhase.RUNNING, GenerationPhase.STOPPING, GenerationPhase.RETIRED];
    for (const [index, to] of life.entries()) {
      assert.equal(
        isLegalPhase({
          from: life[index - 1],
          to
        }),
        true
      );
    }
  });
});

describe("entry statuses", () => {
  for (const from of STATUSES) {
    for (const to of STATUSES) {
      const isLegal = ENTRY_MOVES[from].includes(to);
      it(`${from} -> ${to} is ${isLegal ? "legal" : "refused"}`, () => {
        const state = createSwapperState();
        state.entries.set("main", from);
        const moved = moveEntry({
          state,
          name: "main",
          to
        });
        assert.equal(moved.ok, isLegal);
        assert.equal(state.entries.get("main"), isLegal ? to : from);

        if (!moved.ok) {
          assert.equal(moved.error.kind, Reason.ILLEGAL_TRANSITION);
        }
      });
    }
  }

  it("an entrypoint not started yet can only begin loading", () => {
    for (const to of STATUSES) {
      const state = createSwapperState();
      assert.equal(
        moveEntry({
          state,
          name: "main",
          to
        }).ok,
        to === EntryStatus.LOADING
      );
    }
  });
});

describe("edit statuses", () => {
  for (const from of EDITS) {
    for (const to of EDITS) {
      const isLegal = EDIT_MOVES[from].includes(to);
      it(`${from} -> ${to} is ${isLegal ? "legal" : "refused"}`, () => {
        const state = createSwapperState();
        state.edits.set("id", from);
        assert.equal(
          moveEdit({
            state,
            id: "id",
            to
          }).ok,
          isLegal
        );
      });
    }
  }

  it("an edit is taken in as pending, and only so", () => {
    for (const to of EDITS) {
      assert.equal(
        moveEdit({
          state: createSwapperState(),
          id: "id",
          to
        }).ok,
        to === EditStatus.PENDING
      );
    }
  });
});

describe("a swapper state handed over by an earlier version of the runtime", () => {
  it("is brought to the tables in place, with what it held", () => {
    const legacy = {
      editedIds: new Set(["a"]),
      failedNames: new Set(["main"]),
      failedIds: new Set(["b"]),
      isReconfigureNeeded: true
    };
    const held: object = legacy;
    const adopted = adoptSwapperState(legacy);
    assert.equal<object>(adopted, held);
    assert.deepEqual(failedNames(adopted), ["main"]);
    assert.deepEqual(failedEdits(adopted), ["b"]);
    assert.equal(adopted.edits.get("a"), EditStatus.PENDING);
    assert.equal(adopted.isReconfigureNeeded, true);
    assert.equal("failedNames" in adopted, false);
  });

  it("is left as it is when it already holds the tables", () => {
    const state = createSwapperState();
    state.entries.set("main", EntryStatus.FAILED);
    assert.deepEqual(failedNames(adoptSwapperState(state)), ["main"]);
  });
});
