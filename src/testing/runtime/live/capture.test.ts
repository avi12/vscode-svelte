// What a call into the extension starts while it runs outlives a swap, and ends with the call: a poller, a backoff, a
// child process, a session's socket
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import * as z from "zod";

import { createGuard } from "#lib/zod-guard.ts";
import { createHandles } from "#runtime/live/handles/registry.ts";
import { createTimers } from "#runtime/live/handles/timers.ts";
import { currentInvocation, currentOwner, invoke } from "#runtime/live/operations/invocations.ts";
import { createWithProgress } from "#runtime/live/operations/progress.ts";
import { createOperations } from "#runtime/live/operations/registry.ts";
import { claimWith } from "#runtime/native/modules/tracked/process-handles.ts";
import { createStackOwner } from "#runtime/native/modules/tracked/stack-owner.ts";
import { createTrackedBuiltins } from "#runtime/native/modules/tracked/tracked-builtins.ts";
import { createGenerationClock } from "#runtime/relay/generation-clock.ts";
import { createStore } from "#runtime/swap/kernel.ts";

const waitSchema = z.custom<(milliseconds: number, value: string) => Promise<string>>(
  value => value instanceof Function
);
const isWait = createGuard(waitSchema);

const SCOPE = "entry";
const TICK_MS = 10;
const SETTLE_MS = 60;

function setup() {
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
    store
  });
  const withProgress = createWithProgress({
    operations,
    currentScope: () => SCOPE,
    generationOf: () => 1,
    real: (_options: unknown, task: (progress: unknown, token: unknown) => unknown) => task({}, {})
  });
  function swap() {
    handles.release({
      scope: SCOPE,
      generation: 1
    });
  }
  return {
    handles,
    operations,
    withProgress,
    swap
  };
}

describe("invocations", () => {
  it("a synchronous call settles before it returns and leaves no owner behind", () => {
    let inside: ReturnType<typeof currentInvocation>;
    invoke({
      label: "quick",
      scope: SCOPE,
      task() {
        inside = currentInvocation();
      }
    });
    assert.equal(inside?.settled, true);
    assert.equal(currentOwner(), undefined);
  });

  it("an async call is pending, with an owner, until its promise settles", async () => {
    const gate = Promise.withResolvers<void>();
    const result = invoke({
      label: "slow",
      scope: SCOPE,
      async task() {
        const owner = currentOwner();
        await gate.promise;
        return owner;
      }
    });
    gate.resolve();
    assert.equal((await result)?.lifetime, "operation");
  });
});

describe("work inside a progress operation", () => {
  it("a poller keeps ticking over a swap and stops when the task settles", async context => {
    const { handles, withProgress, swap } = setup();
    const timers = createTimers({ handles });
    let ticks = 0;
    const gate = Promise.withResolvers<void>();
    const task = withProgress({ title: "poll" }, async () => {
      timers.setInterval(() => (ticks += 1), TICK_MS);
      await gate.promise;
    });
    context.after(() => gate.resolve());
    swap();
    const before = ticks;
    await sleep(SETTLE_MS);
    assert.ok(ticks > before, "still ticking after the swap");
    gate.resolve();
    await task;
    await sleep(TICK_MS * 2);
    const after = ticks;
    await sleep(SETTLE_MS);
    assert.equal(ticks, after);
  });

  it("a backoff wait resolves after a swap inside it, and never outside", async () => {
    const { handles, withProgress, swap } = setup();
    const { modules } = createTrackedBuiltins(handles);
    const wait: unknown = modules.get("timers/promises")?.["setTimeout"];
    assert.ok(isWait(wait));
    const inside = withProgress({ title: "retry" }, () => wait(SETTLE_MS, "retried"));
    const outside = wait(SETTLE_MS, "lost");
    swap();
    assert.equal(await inside, "retried");
    const outcome = await Promise.race([outside, sleep(SETTLE_MS * 3, "never")]);
    assert.equal(outcome, "never");
  });

  it("a child process runs on over a swap and is ended with the operation", async context => {
    const { handles, withProgress, swap } = setup();
    const stackOwner = createStackOwner({
      handles,
      isDependency: () => true,
      fetch: undefined
    });
    context.after(
      claimWith({
        token: "child-test",
        claimant: stackOwner.claim
      })
    );
    const gate = Promise.withResolvers<void>();
    let exited: Promise<unknown> = Promise.resolve();
    const task = withProgress({ title: "tool" }, async () => {
      const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"]);
      exited = once(child, "exit");
      await once(child, "spawn");
      await gate.promise;
    });
    context.after(() => gate.resolve());
    await sleep(SETTLE_MS);
    swap();
    const state = await Promise.race([exited.then(() => "exited"), sleep(SETTLE_MS, "alive")]);
    assert.equal(state, "alive");
    gate.resolve();
    await task;
    await exited;
  });

  it("a child process outside any operation is left alone", async context => {
    const { handles, swap } = setup();
    const stackOwner = createStackOwner({
      handles,
      isDependency: () => true,
      fetch: undefined
    });
    context.after(
      claimWith({
        token: "plain-child-test",
        claimant: stackOwner.claim
      })
    );
    const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"]);
    context.after(() => child.kill());
    await once(child, "spawn");
    swap();
    await sleep(SETTLE_MS);
    assert.equal(child.exitCode, null);
  });
});

describe("sockets of a session", () => {
  it("a server made while a call is pending outlives a swap; one made outside ends with it", async context => {
    const { handles, swap } = setup();
    const stackOwner = createStackOwner({
      handles,
      isDependency: () => true,
      fetch: undefined
    });
    context.after(
      claimWith({
        token: "socket-test",
        claimant: stackOwner.claim
      })
    );
    const plain = createServer().listen(0);
    const session = invoke({
      label: "startSession",
      scope: SCOPE,
      task: () => createServer().listen(0)
    });
    context.after(() => {
      plain.close();
      session.close();
    });
    swap();
    await sleep(SETTLE_MS);
    assert.equal(plain.listening, false);
    assert.equal(session.listening, true);
  });
});
