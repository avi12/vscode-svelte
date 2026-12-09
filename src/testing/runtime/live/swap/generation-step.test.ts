import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { runEffects } from "#runtime/host/state/effects.ts";
import { ClockGeneration, Effect, GenerationEvent } from "#runtime/host/state/generation/names.ts";
import type { EffectData } from "#runtime/host/state/generation/names.ts";
import { step } from "#runtime/host/state/generation/step.ts";
import { stepSwitch, SwitchEvent, SwitchPhase } from "#runtime/host/state/generation/switch.ts";
import { Reason } from "#runtime/host/state/result.ts";
import { GENERATION_MOVES, GenerationPhase, isLegalPhase } from "#runtime/host/state/states.ts";
import type { Phase } from "#runtime/host/state/states.ts";

const PHASES: (Phase | undefined)[] = [undefined, ...Object.values(GenerationPhase)];
const GENERATION = 3;

function generationAt(phase: Phase | undefined) {
  return {
    name: "main",
    generation: GENERATION,
    phase
  };
}

function types(effects: EffectData[]) {
  return effects.map(({ type }) => type);
}

/** The phase each event moves to, which `GENERATION_MOVES` must allow. */
const TARGETS = {
  [GenerationEvent.START]: GenerationPhase.STARTING,
  [GenerationEvent.ACTIVATED]: GenerationPhase.RUNNING,
  [GenerationEvent.ACTIVATE_FAILED]: GenerationPhase.STOPPING,
  [GenerationEvent.STOP]: GenerationPhase.STOPPING,
  [GenerationEvent.TORN_DOWN]: GenerationPhase.RETIRED
};

describe("step of a generation", () => {
  it("makes exactly the moves the table lists, and refuses every other as an effect", () => {
    for (const [type, to] of Object.entries(TARGETS)) {
      for (const phase of PHASES) {
        const { state, effects } = step({
          state: generationAt(phase),
          event: {
            type
          }
        });
        if (
          isLegalPhase({
            from: phase,
            to
          })
        ) {
          assert.equal(state.phase, to, `${type} from ${phase}`);
          assert.ok(!types(effects).includes(Effect.REFUSE), `${type} from ${phase}`);
          continue;
        }

        assert.equal(state.phase, phase, `${type} from ${phase}`);
        assert.deepEqual(types(effects), [Effect.REFUSE], `${type} from ${phase}`);
      }
    }
  });

  it("agrees with the table about which phases may stop", () => {
    const mayStop = PHASES.filter(
      phase => phase !== undefined && GENERATION_MOVES[phase].includes(GenerationPhase.STOPPING)
    );
    assert.deepEqual(mayStop, [GenerationPhase.STARTING, GenerationPhase.RUNNING]);
  });

  it("stops by deactivating, then disposing subscriptions, registrations and handles, in that order", () => {
    const { effects } = step({
      state: generationAt(GenerationPhase.RUNNING),
      event: {
        type: GenerationEvent.STOP
      }
    });
    assert.deepEqual(types(effects), [
      Effect.DEACTIVATE,
      Effect.DISPOSE_SUBSCRIPTIONS,
      Effect.DISPOSE_REGISTRATIONS,
      Effect.RELEASE_HANDLES
    ]);
    assert.equal(effects.at(-1)?.generation, GENERATION);
  });

  it("says a stop of what is not running is `not-running`", () => {
    const { effects } = step({
      state: generationAt(undefined),
      event: {
        type: GenerationEvent.STOP
      }
    });
    assert.equal(effects[0]?.reason, Reason.NOT_RUNNING);
  });

  it("logs, retires the clock and tears down when activation fails", () => {
    const { state, effects } = step({
      state: generationAt(GenerationPhase.STARTING),
      event: {
        type: GenerationEvent.ACTIVATE_FAILED,
        message: "boom"
      }
    });
    assert.equal(state.phase, GenerationPhase.STOPPING);
    assert.deepEqual(types(effects).slice(0, 2), [Effect.LOG, Effect.RETIRE_CLOCK]);
    assert.equal(effects[0]?.message, "boom");
  });

  it("golden: every event from every phase", context => {
    const matrix = Object.keys(TARGETS).map(type => ({
      type,
      from: Object.fromEntries(
        PHASES.map(phase => [
          String(phase),
          step({
            state: generationAt(phase),
            event: {
              type,
              message: "boom"
            }
          })
        ])
      )
    }));
    context.assert.snapshot(matrix);
  });
});

const SWITCH_EVENTS = Object.values(SwitchEvent);
const SWITCH_PHASES = Object.values(SwitchPhase);

describe("stepSwitch", () => {
  it("golden: every event in every phase, with and without a previous generation", context => {
    const matrix = [true, false].map(hasPrevious => ({
      hasPrevious,
      events: Object.fromEntries(
        SWITCH_EVENTS.map(type => [
          type,
          Object.fromEntries(
            SWITCH_PHASES.map(phase => [
              phase,
              stepSwitch({
                state: {
                  phase,
                  name: "main",
                  hasPrevious
                },
                event: {
                  type,
                  isRestored: true
                }
              })
            ])
          )
        ])
      )
    }));
    context.assert.snapshot(matrix);
  });

  it("brings the previous generation back when the next fails, and publishes when that fails too", () => {
    const restoring = stepSwitch({
      state: {
        phase: SwitchPhase.ACTIVATING,
        name: "main",
        hasPrevious: true
      },
      event: {
        type: SwitchEvent.ACTIVATE_FAILED
      }
    });
    assert.equal(restoring.state.phase, SwitchPhase.RESTORING);
    assert.deepEqual(restoring.effects, [
      {
        type: Effect.RETIRE_CLOCK,
        name: "main",
        generation: ClockGeneration.FRESH
      },
      {
        type: Effect.ACTIVATE_PREVIOUS,
        name: "main"
      }
    ]);
    const lost = stepSwitch({
      state: restoring.state,
      event: {
        type: SwitchEvent.RESTORED,
        isRestored: false
      }
    });
    assert.deepEqual(types(lost.effects), [Effect.PUBLISH]);
    assert.equal(lost.state.isRestored, false);
  });

  it("fails at once when nothing ran before", () => {
    const { state, effects } = stepSwitch({
      state: {
        phase: SwitchPhase.ACTIVATING,
        name: "main",
        hasPrevious: false
      },
      event: {
        type: SwitchEvent.ACTIVATE_FAILED
      }
    });
    assert.equal(state.phase, SwitchPhase.DONE);
    assert.deepEqual(effects, []);
  });
});

describe("runEffects", () => {
  it("runs the effects in order and captures the one that throws, with its logged line", async () => {
    const ran: string[] = [];
    const logged: string[] = [];
    const outcomes = await runEffects({
      effects: [
        {
          type: Effect.DEACTIVATE,
          onError: "deactivate threw"
        },
        { type: Effect.DISPOSE_SUBSCRIPTIONS },
        { type: Effect.RELEASE_HANDLES }
      ],
      handlers: {
        [Effect.DEACTIVATE]() {
          ran.push("deactivate");
          throw new Error("nope");
        },
        [Effect.DISPOSE_SUBSCRIPTIONS]: () => ran.push("subscriptions"),
        [Effect.RELEASE_HANDLES]: () => ran.push("handles")
      },
      log: message => logged.push(message)
    });
    assert.deepEqual(ran, ["deactivate", "subscriptions", "handles"]);
    assert.deepEqual(
      outcomes.map(({ result }) => result.ok),
      [false, true, true]
    );
    const [first] = outcomes;
    assert.ok(first && !first.result.ok);
    assert.equal(first.result.error.kind, Reason.DEACTIVATE_FAILED);
    assert.equal(first.result.error.message, "nope");
    assert.match(logged[0] ?? "", /^deactivate threw\n/);
  });

  it("passes a handler's own result through", async () => {
    const [outcome] = await runEffects({
      effects: [{ type: Effect.ACTIVATE_NEXT }],
      handlers: {
        [Effect.ACTIVATE_NEXT]: () => ({
          ok: false,
          error: {
            kind: Reason.ACTIVATE_FAILED,
            message: "x"
          }
        })
      },
      log: () => undefined
    });
    assert.ok(outcome && !outcome.result.ok);
    assert.equal(outcome.result.error.message, "x");
  });

  it("answers an effect with no handler as a failure instead of skipping the rest", async () => {
    const outcomes = await runEffects({
      effects: [{ type: Effect.LOG }, { type: Effect.PUBLISH }],
      handlers: {
        [Effect.PUBLISH]: () => 1
      },
      log: () => undefined
    });
    assert.deepEqual(
      outcomes.map(({ result }) => result.ok),
      [false, true]
    );
  });
});
