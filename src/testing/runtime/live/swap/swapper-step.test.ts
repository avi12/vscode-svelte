import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PlanKind } from "#runtime/host/changes/plan.cjs";
import { runEffects } from "#runtime/host/state/effects.cjs";
import { Reason } from "#runtime/host/state/result.cjs";
import { EDIT_MOVES, EditStatus, ENTRY_MOVES, EntryStatus } from "#runtime/host/state/states.cjs";
import type { EditState, Status } from "#runtime/host/state/states.cjs";
import { SwapperEffect, SwapperEvent } from "#runtime/host/state/swapper/names.cjs";
import type { SwapperEffectData, SwapperEventData } from "#runtime/host/state/swapper/names.cjs";
import { apply, dispatch } from "#runtime/host/state/swapper/shell.cjs";
import { step } from "#runtime/host/state/swapper/step.cjs";

const STATUSES: (Status | undefined)[] = [undefined, ...Object.values(EntryStatus)];
const EDIT_STATUSES: (EditState | undefined)[] = [undefined, ...Object.values(EditStatus)];

function stateWith({ entry, edit }: { entry?: Status | undefined; edit?: EditState | undefined }) {
  return {
    entries: new Map(entry === undefined ? [] : [["main", entry]]),
    edits: new Map(edit === undefined ? [] : [["a.ts", edit]]),
    isReconfigureNeeded: false
  };
}

function view({ state, effects }: ReturnType<typeof step>) {
  return {
    entries: Object.fromEntries(state.entries),
    edits: Object.fromEntries(state.edits),
    isReconfigureNeeded: state.isReconfigureNeeded,
    effects
  };
}

function types(effects: SwapperEffectData[]) {
  return effects.map(({ type }) => type);
}

const swap = {
  kind: PlanKind.SWAP,
  isNoop: false,
  invalidate: ["a.ts"],
  stop: ["gone"],
  start: [{ name: "main" }]
};

describe("step of the swapper", () => {
  it("moves an entry exactly as the table lists, and a refusal is only a log line", () => {
    const targets = {
      [SwapperEvent.START]: EntryStatus.LOADING,
      [SwapperEvent.LOADED]: EntryStatus.RUNNING,
      [SwapperEvent.LOAD_FAILED]: EntryStatus.FAILED
    };
    for (const [type, to] of Object.entries(targets)) {
      for (const entry of STATUSES) {
        const { state, effects } = step({
          state: stateWith({ entry }),
          event: {
            type,
            name: "main"
          }
        });
        const isLegal = entry === undefined ? to === EntryStatus.LOADING : ENTRY_MOVES[entry].includes(to);
        const kept = types(effects).filter(kind => kind !== SwapperEffect.IMPORT_ENTRY);
        assert.equal(state.entries.get("main"), isLegal ? to : entry, `${type} from ${entry}`);
        assert.deepEqual(kept, isLegal ? [] : [SwapperEffect.LOG], `${type} from ${entry}`);
      }
    }
  });

  it("takes an edit in along the edit table, once", () => {
    for (const edit of EDIT_STATUSES) {
      const { state, effects } = step({
        state: stateWith({ edit }),
        event: {
          type: SwapperEvent.EDIT,
          ids: ["a.ts"]
        }
      });
      const isLegal = edit === undefined || EDIT_MOVES[edit].includes(EditStatus.PENDING);
      assert.equal(state.edits.get("a.ts"), EditStatus.PENDING, `from ${edit}`);
      const isRefused = !isLegal && edit !== EditStatus.PENDING;
      assert.equal(effects.length, isRefused ? 1 : 0, `from ${edit}`);
    }
  });

  it("flush takes the pending edits and asks for a plan of them", () => {
    const state = stateWith({ edit: EditStatus.PENDING });
    state.edits.set("b.ts", EditStatus.FAILED);
    const result = step({
      state,
      event: {
        type: SwapperEvent.FLUSH
      }
    });
    assert.deepEqual(result.effects, [
      {
        type: SwapperEffect.PLAN,
        ids: ["a.ts"]
      }
    ]);
    assert.deepEqual([...result.state.edits], [["b.ts", EditStatus.FAILED]]);
    assert.equal(state.edits.size, 2, "the state given is not touched");
  });

  it("a swap plan invalidates, stops what is gone, marks stale and starts, in that order", () => {
    const state = stateWith({ entry: EntryStatus.RUNNING });
    state.entries.set("gone", EntryStatus.RUNNING);
    const result = step({
      state,
      event: {
        type: SwapperEvent.PLANNED,
        plan: swap
      }
    });
    assert.deepEqual(types(result.effects), [
      SwapperEffect.INVALIDATE,
      SwapperEffect.STOP_ENTRY,
      SwapperEffect.LOG,
      SwapperEffect.START_ALL
    ]);
    assert.deepEqual(Object.fromEntries(result.state.entries), { main: EntryStatus.STALE });
  });

  it("a noop plan, and a plan that is not a swap, ask for nothing", () => {
    for (const plan of [
      {
        ...swap,
        isNoop: true
      },
      { kind: PlanKind.RESTART_HOST },
      { kind: PlanKind.PENDING_RELOAD }
    ]) {
      const { effects } = step({
        state: stateWith({}),
        event: {
          type: SwapperEvent.PLANNED,
          plan
        }
      });
      assert.deepEqual(effects, []);
    }
  });

  it("settles a started batch by clearing every failed edit, and a lost one by holding its own", () => {
    const state = stateWith({ edit: EditStatus.FAILED });
    state.edits.set("b.ts", EditStatus.PENDING);
    const started = step({
      state,
      event: {
        type: SwapperEvent.SETTLED,
        ids: ["b.ts"],
        isStarted: true,
        hasStale: true
      }
    });
    assert.deepEqual([...started.state.edits], [["b.ts", EditStatus.PENDING]]);
    assert.deepEqual(types(started.effects), [SwapperEffect.ADOPT_VIEWS, SwapperEffect.REPORT_SWAP]);
    const lost = step({
      state,
      event: {
        type: SwapperEvent.SETTLED,
        ids: ["b.ts"],
        isStarted: false,
        hasStale: true
      }
    });
    assert.equal(lost.state.edits.get("b.ts"), EditStatus.FAILED);
    assert.deepEqual(types(lost.effects), [SwapperEffect.ADOPT_VIEWS]);
  });

  it("retries the owners and what failed, in the order of the entrypoints on disk", () => {
    const state = stateWith({ entry: EntryStatus.FAILED });
    state.entries.set("other", EntryStatus.RUNNING);
    const { effects } = step({
      state,
      event: {
        type: SwapperEvent.RETRY,
        owners: ["other"],
        discovered: ["other", "main", "third"]
      }
    });
    assert.deepEqual(effects[0], {
      type: SwapperEffect.START_ALL,
      names: ["other", "main"]
    });
    const none = step({
      state: stateWith({ entry: EntryStatus.RUNNING }),
      event: {
        type: SwapperEvent.RETRY,
        owners: [],
        discovered: ["main"]
      }
    });
    assert.deepEqual(none.effects, []);
  });

  it("a configuration change while closed is held, and otherwise replaces the runner first", () => {
    const closed = step({
      state: stateWith({}),
      event: {
        type: SwapperEvent.RECONFIGURE,
        isClosed: true
      }
    });
    assert.equal(closed.state.isReconfigureNeeded, true);
    assert.deepEqual(closed.effects, []);
    const open = step({
      state: {
        ...stateWith({}),
        isReconfigureNeeded: true
      },
      event: {
        type: SwapperEvent.RECONFIGURE,
        isClosed: false
      }
    });
    assert.equal(open.state.isReconfigureNeeded, false);
    assert.deepEqual(types(open.effects), [SwapperEffect.REPLACE_RUNNER]);
    const replaced = step({
      state: stateWith({ edit: EditStatus.PENDING }),
      event: {
        type: SwapperEvent.RUNNER_REPLACED,
        discovered: ["main"]
      }
    });
    assert.equal(replaced.state.edits.size, 0);
    assert.deepEqual(types(replaced.effects), [
      SwapperEffect.START_ALL,
      SwapperEffect.ADOPT_VIEWS,
      SwapperEffect.REPORT_RECONFIGURED
    ]);
  });

  it("golden: every event from every entry status and edit status", context => {
    const events: SwapperEventData[] = Object.values(SwapperEvent).map(type => ({
      type,
      name: "main",
      ids: ["a.ts"],
      names: ["main"],
      owners: ["main"],
      discovered: ["main"],
      plan: swap,
      isStarted: true,
      hasStale: true,
      isClosed: false
    }));
    const matrix = Object.fromEntries(
      events.map(event => [
        event.type,
        Object.fromEntries(
          STATUSES.flatMap(entry =>
            EDIT_STATUSES.map(edit => [
              `entry ${entry}, edit ${edit}`,
              view(
                step({
                  state: stateWith({
                    entry,
                    edit
                  }),
                  event
                })
              )
            ])
          )
        )
      ])
    );
    context.assert.snapshot(matrix);
  });
});

describe("shell of the swapper", () => {
  it("applies an event in place, so a state handed over stays the same object", () => {
    const state = stateWith({ edit: EditStatus.FAILED });
    const effects = apply({
      state,
      event: {
        type: SwapperEvent.EDIT,
        ids: ["a.ts", "new.ts"]
      }
    });
    assert.deepEqual(effects, []);
    assert.deepEqual(
      [...state.edits],
      [
        ["a.ts", EditStatus.PENDING],
        ["new.ts", EditStatus.PENDING]
      ]
    );
  });

  it("runs the effects in order and captures one that throws, the rest still running", async () => {
    const ran: string[] = [];
    const logged: string[] = [];
    const state = stateWith({ entry: EntryStatus.RUNNING });
    state.entries.set("gone", EntryStatus.RUNNING);
    const outcomes = await dispatch({
      state,
      event: {
        type: SwapperEvent.PLANNED,
        plan: swap
      },
      handlers: {
        [SwapperEffect.INVALIDATE]: () => ran.push("invalidate"),
        [SwapperEffect.STOP_ENTRY]() {
          ran.push("stop");
          throw new Error("stuck");
        },
        [SwapperEffect.LOG]: ({ message }) => ran.push(`log ${message}`),
        [SwapperEffect.START_ALL]: () => ran.push("start")
      },
      log: message => logged.push(message)
    });
    assert.deepEqual(ran, ["invalidate", "stop", "log Removed the entrypoint gone", "start"]);
    const stopped = outcomes.find(({ effect }) => effect.type === SwapperEffect.STOP_ENTRY);
    assert.equal(stopped?.result.ok, false);
    assert.ok(!stopped?.result.ok && stopped?.result.error.kind === Reason.STOP_FAILED);
    assert.deepEqual([...state.entries], [["main", EntryStatus.STALE]]);
  });

  it("reports a throw of an import as `load-failed`, with the line the step named", async () => {
    const logged: string[] = [];
    const outcomes = await runEffects({
      effects: step({
        state: stateWith({}),
        event: {
          type: SwapperEvent.START,
          name: "main"
        }
      }).effects,
      handlers: {
        [SwapperEffect.IMPORT_ENTRY]() {
          throw new Error("syntax");
        }
      },
      log: message => logged.push(message)
    });
    const [outcome] = outcomes;
    assert.ok(outcome !== undefined && !outcome.result.ok && outcome.result.error.kind === Reason.LOAD_FAILED);
    assert.match(logged[0] ?? "", /^Kept the running version of main: the edit failed to load\n(Error: )?syntax/);
  });
});
