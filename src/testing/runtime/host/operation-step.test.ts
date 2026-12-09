import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { Effect, GenerationEvent, step } from "#runtime/host/state/generation-step.cjs";
import type { GenerationState } from "#runtime/host/state/generation-step.cjs";
import { describeStillRunning } from "#runtime/host/state/operation-step.cjs";
import type { OperationInfo } from "#runtime/host/state/operation-step.cjs";
import { GenerationPhase } from "#runtime/host/state/states.cjs";

const STARTED_AT = 1000;
const STREAM: OperationInfo = {
  id: "a",
  name: "stream consumer",
  kind: "invocation",
  origin: "command.sync",
  startedAt: STARTED_AT
};
const POLLER: OperationInfo = {
  id: "b",
  name: "poller",
  kind: "detached",
  origin: "task.poll",
  startedAt: STARTED_AT
};
const SESSION: OperationInfo = {
  id: "s1",
  name: "debug session",
  kind: "resource",
  origin: "debug session",
  startedAt: STARTED_AT
};

function running(operations: OperationInfo[] = []): GenerationState {
  return {
    name: "main",
    generation: 2,
    phase: GenerationPhase.RUNNING,
    operations,
    isDeactivateDeferred: false
  };
}

function types(effects: { type: string }[]) {
  return effects.map(({ type }) => type);
}

function apply(
  state: GenerationState,
  ...events: {
    type: string;
    [key: string]: unknown;
  }[]
) {
  const all: {
    type: string;
    message?: string;
  }[] = [];
  let current = state;
  for (const event of events) {
    const result = step({
      state: current,
      event
    });
    current = result.state;
    all.push(...result.effects);
  }
  return {
    state: current,
    effects: all
  };
}

describe("operations in the step of a generation", () => {
  it("stops at once with nothing open: deactivate runs and nothing is deferred", () => {
    const { state, effects } = apply(running(), { type: GenerationEvent.STOP });
    assert.deepEqual(types(effects), [
      Effect.DEACTIVATE,
      Effect.DISPOSE_SUBSCRIPTIONS,
      Effect.DISPOSE_REGISTRATIONS,
      Effect.RELEASE_HANDLES
    ]);
    assert.equal(state.isDeactivateDeferred, false);
  });

  for (const operation of [STREAM, POLLER, SESSION]) {
    it(`defers deactivate while a ${operation.kind} operation is open`, () => {
      const { state, effects } = apply(running([operation]), { type: GenerationEvent.STOP });
      assert.deepEqual(types(effects), [
        Effect.DISPOSE_SUBSCRIPTIONS,
        Effect.DISPOSE_REGISTRATIONS,
        Effect.RELEASE_HANDLES
      ]);
      assert.equal(effects.at(-1)?.type, Effect.RELEASE_HANDLES);
      assert.equal(Object(effects.at(-1)).isKeepingOperations, true);
      assert.equal(state.isDeactivateDeferred, true);
    });
  }

  it("a forced stop (shutdown) keeps nothing alive", () => {
    const { effects, state } = apply(running([STREAM]), {
      type: GenerationEvent.STOP,
      isForced: true
    });
    assert.ok(types(effects).includes(Effect.DEACTIVATE));
    assert.equal(state.isDeactivateDeferred, false);
  });

  it("closes each operation as it settles and runs the late deactivate after the last", () => {
    const stopped = apply(running([STREAM, POLLER]), { type: GenerationEvent.STOP }).state;
    const first = apply(stopped, {
      type: GenerationEvent.OPERATION_SETTLED,
      operationId: "a"
    });
    assert.deepEqual(types(first.effects), [Effect.OPERATION_CLOSE]);
    const last = apply(first.state, {
      type: GenerationEvent.OPERATION_SETTLED,
      operationId: "b"
    });
    assert.deepEqual(types(last.effects), [Effect.OPERATION_CLOSE, Effect.DEFER_DEACTIVATE, Effect.LOG]);
    assert.equal(last.effects[2]?.message, 'Operation "poller" finished; old module released');
    assert.equal(last.state.isDeactivateDeferred, false);
  });

  it("settling on a generation that still runs only closes the operation", () => {
    const { effects } = apply(running([STREAM]), {
      type: GenerationEvent.OPERATION_SETTLED,
      operationId: "a"
    });
    assert.deepEqual(types(effects), [Effect.OPERATION_CLOSE]);
  });

  it("ignores a settle or expiry of an operation it does not hold, and a second settle", () => {
    assert.deepEqual(
      apply(running(), {
        type: GenerationEvent.OPERATION_SETTLED,
        operationId: "zz"
      }).effects,
      []
    );
    assert.deepEqual(
      apply(running(), {
        type: GenerationEvent.OPERATION_EXPIRED,
        operationId: "zz"
      }).effects,
      []
    );
    const twice = apply(
      running([STREAM]),
      {
        type: GenerationEvent.OPERATION_SETTLED,
        operationId: "a"
      },
      {
        type: GenerationEvent.OPERATION_SETTLED,
        operationId: "a"
      }
    );
    assert.deepEqual(types(twice.effects), [Effect.OPERATION_CLOSE]);
  });

  it("opens an operation once: watch it, and ignore a repeat", () => {
    const { state, effects } = apply(
      running(),
      {
        type: GenerationEvent.OPERATION_OPEN,
        operation: STREAM
      },
      {
        type: GenerationEvent.OPERATION_OPEN,
        operation: STREAM
      }
    );
    assert.deepEqual(types(effects), [Effect.OPERATION_OPEN]);
    assert.equal(state.operations?.length, 1);
  });

  it("cuts off an operation past its bound: a visible log, abort, then the same release as a settle", () => {
    const stopped = apply(running([STREAM]), { type: GenerationEvent.STOP }).state;
    const { effects, state } = apply(stopped, {
      type: GenerationEvent.OPERATION_EXPIRED,
      operationId: "a",
      minutes: 5
    });
    assert.deepEqual(types(effects), [
      Effect.LOG,
      Effect.OPERATION_ABORT,
      Effect.OPERATION_CLOSE,
      Effect.DEFER_DEACTIVATE,
      Effect.LOG
    ]);
    assert.match(effects[0]?.message ?? "", /^Cut off operation "stream consumer" after 5 minutes/);
    assert.equal(state.isDeactivateDeferred, false);
    // the abort's own settle arrives later and changes nothing
    assert.deepEqual(
      apply(state, {
        type: GenerationEvent.OPERATION_SETTLED,
        operationId: "a"
      }).effects,
      []
    );
  });

  it("a RESOURCE session outlives several swaps: only its generation's last release runs deactivate", () => {
    // Swap 1 stops generation 2 with the session open; generation 3 starts and is stopped by swap 2, each with the session
    const first = apply(running([SESSION]), { type: GenerationEvent.STOP });
    const second = apply(
      {
        ...running([SESSION]),
        generation: 3
      },
      { type: GenerationEvent.STOP }
    );
    assert.equal(first.state.isDeactivateDeferred, true);
    assert.equal(second.state.isDeactivateDeferred, true);
    assert.ok(![...first.effects, ...second.effects].some(({ type }) => type === Effect.DEACTIVATE));
    const ended = apply(first.state, {
      type: GenerationEvent.OPERATION_SETTLED,
      operationId: "s1"
    });
    assert.deepEqual(types(ended.effects), [Effect.OPERATION_CLOSE, Effect.DEFER_DEACTIVATE, Effect.LOG]);
    assert.equal(ended.effects[2]?.message, 'Operation "debug session" finished; old module released');
  });

  it("names the kind and origin in the swap line, pluralised, with whole seconds", () => {
    const now = STARTED_AT + 12_000;
    assert.equal(
      describeStillRunning({
        operations: [],
        now
      }),
      undefined
    );
    assert.equal(
      describeStillRunning({
        operations: [SESSION],
        now
      }),
      'Swapped; 1 operation still running: "debug session" (resource, started by debug session, 12 s)'
    );
    assert.equal(
      describeStillRunning({
        operations: [STREAM, POLLER],
        now
      }),
      'Swapped; 2 operations still running: "stream consumer" (invocation, started by command.sync, 12 s), "poller" (detached, started by task.poll, 12 s)'
    );
  });
});
