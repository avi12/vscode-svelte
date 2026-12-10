import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createHandles, Lifetime } from "#runtime/live/handles/registry.ts";
import { OperationKind, SwapPolicy } from "#runtime/live/operations/kinds.ts";
import type { OperationKindName, SwapPolicyName } from "#runtime/live/operations/kinds.ts";
import { createOperations } from "#runtime/live/operations/registry.ts";
import { createGenerationClock } from "#runtime/relay/generation-clock.ts";
import { createStore } from "#runtime/swap/kernel.ts";

const SCOPE = "entry";

function setup(
  options: {
    maxOperationMinutes?: number;
    onCutOff?: (operation: unknown) => unknown;
  } = {}
) {
  const store = createStore();
  const clock = createGenerationClock(store);
  const handles = createHandles({
    store,
    clock,
    currentScope: () => SCOPE,
    resetContext: () => undefined
  });
  const operations = createOperations({
    handles,
    store,
    ...options
  });
  const cancelled: string[] = [];
  function own(name: string) {
    return handles.own({
      handle: name,
      cancel: () => cancelled.push(name)
    });
  }
  function release(generation: number) {
    return handles.release({
      scope: SCOPE,
      generation
    });
  }
  return {
    handles,
    operations,
    cancelled,
    own,
    release
  };
}

function opener(operations: ReturnType<typeof setup>["operations"]) {
  return function open({ name = "poller", shouldReuse = false } = {}) {
    return operations.open({
      name,
      scope: SCOPE,
      generation: 1,
      shouldReuse
    });
  };
}

describe("operations", () => {
  it("keeps an operation's handles over a release and ends a generation's", () => {
    const { handles, operations, cancelled, own, release } = setup();
    const open = opener(operations);
    const operation = open();
    operations.run({
      operation,
      task: () => own("timer")
    });
    own("registration");
    release(1);
    assert.deepEqual(cancelled, ["registration"]);
    assert.equal(operation.handles, 1);
    assert.equal(handles.lifetimeOf(undefined), Lifetime.GENERATION);
  });

  it("ends its handles at settle, once, and later ones at once", async () => {
    const { operations, cancelled, own } = setup();
    const open = opener(operations);
    const operation = open();
    operations.run({
      operation,
      task: () => own("a")
    });
    operations.settle(operation);
    operations.endOperation(operation);
    await operation.done;
    assert.deepEqual(cancelled, ["a"]);
    assert.equal(operation.settled, true);
    operations.run({
      operation,
      task: () => own("late")
    });
    assert.deepEqual(cancelled, ["a"]);
  });

  it("inherits the operation across async hops", async () => {
    const { operations, cancelled, own, release } = setup();
    const open = opener(operations);
    const operation = open();
    await operations.run({
      operation,
      async task() {
        await new Promise(resolve => setImmediate(resolve));
        own("after-await");
      }
    });
    release(5);
    assert.deepEqual(cancelled, []);
    operations.settle(operation);
    assert.deepEqual(cancelled, ["after-await"]);
  });

  it("reuses a running operation by name, until it settled", () => {
    const { operations } = setup();
    const open = opener(operations);
    const first = open({
      name: "poller",
      shouldReuse: true
    });
    assert.equal(
      open({
        name: "poller",
        shouldReuse: true
      }),
      first
    );
    assert.notEqual(
      open({
        name: "other",
        shouldReuse: true
      }),
      first
    );
    assert.notEqual(open({ name: "poller" }), first);
    operations.settle(first);
    assert.notEqual(
      open({
        name: "poller",
        shouldReuse: true
      }),
      first
    );
  });

  it("holds several operations of one generation apart", () => {
    const { operations, cancelled, own } = setup();
    const open = opener(operations);
    const one = open({ name: "one" });
    const two = open({ name: "two" });
    operations.run({
      operation: one,
      task: () => own("one")
    });
    operations.run({
      operation: two,
      task: () => own("two")
    });
    assert.deepEqual(
      operations.list().map(item => item.name),
      ["one", "two"]
    );
    operations.settle(one);
    assert.deepEqual(cancelled, ["one"]);
    assert.deepEqual(operations.running("two"), [two]);
  });

  it("leaves nothing behind after settle", () => {
    const { operations } = setup();
    const open = opener(operations);
    operations.settle(open());
    assert.deepEqual(operations.running(), []);
    assert.deepEqual(operations.list(), []);
  });

  it("aborts at the bound, ends the handles and tells", async () => {
    const cut: unknown[] = [];
    const { operations, cancelled, own } = setup({
      maxOperationMinutes: 0.0001,
      onCutOff: operation => cut.push(operation)
    });
    const open = opener(operations);
    const operation = open();
    operations.run({
      operation,
      task: () => own("x")
    });
    await operation.done;
    assert.equal(operation.signal.aborted, true);
    assert.deepEqual(cancelled, ["x"]);
    assert.deepEqual(cut, [operation]);
  });

  it("takes a later bound for operations opened after it", () => {
    const { operations } = setup();
    const open = opener(operations);
    operations.setMaxOperationMinutes(0.0001);
    const operation = open();
    assert.equal(operation.signal.aborted, false);
    operations.abort({
      operation,
      reason: "stop"
    });
    assert.equal(operation.signal.reason, "stop");
  });

  it("carries a port", () => {
    const { operations } = setup();
    const open = opener(operations);
    const port = open().port();
    const seen: unknown[] = [];
    const stop = port.listen(value => seen.push(value));
    port.send(1);
    stop();
    port.send(2);
    assert.deepEqual(seen, [1]);
    assert.equal(port.latest(), 2);
  });

  it("aborts all on dispose", () => {
    const { operations } = setup();
    const open = opener(operations);
    const operation = open();
    operations.dispose();
    assert.equal(operation.signal.aborted, true);
    assert.deepEqual(operations.running(), []);
  });

  it("ends close-on-swap, moves transfer and leaves keep, and never bounds a resource", () => {
    const { operations } = setup({ maxOperationMinutes: 0.0001 });
    function make({ name, policy, kind }: { name: string; policy: SwapPolicyName; kind?: OperationKindName }) {
      return operations.open({
        name,
        scope: SCOPE,
        generation: 1,
        policy,
        ...(kind ? { kind } : {})
      });
    }
    const closing = make({
      name: "stream consumer",
      policy: SwapPolicy.CLOSE_ON_SWAP
    });
    const moving = make({
      name: "child process",
      policy: SwapPolicy.TRANSFER,
      kind: OperationKind.RESOURCE
    });
    const staying = make({
      name: "socket",
      policy: SwapPolicy.KEEP,
      kind: OperationKind.RESOURCE
    });
    operations.swapped({
      scope: SCOPE,
      generation: 1,
      next: 2
    });
    assert.equal(closing.settled, true);
    assert.equal(moving.generation, 2);
    assert.equal(staying.generation, 1);
    assert.equal(staying.signal.aborted, false);
  });

  it("a session-owned child process and message loop survive a swap and end with the session", () => {
    const { operations, cancelled, own, release } = setup();
    const session = operations.open({
      name: "debug adapter",
      key: "session-7",
      scope: SCOPE,
      generation: 1,
      kind: OperationKind.RESOURCE,
      policy: SwapPolicy.KEEP
    });
    operations.run({
      operation: session,
      task() {
        own("child process");
        own("message loop");
      }
    });
    release(1);
    operations.swapped({
      scope: SCOPE,
      generation: 1,
      next: 2
    });
    assert.deepEqual(cancelled, []);
    assert.equal(operations.byKey("session-7"), session);
    operations.close("session-7");
    assert.deepEqual(cancelled, ["child process", "message loop"]);
    assert.equal(operations.byKey("session-7"), undefined);
  });
});
