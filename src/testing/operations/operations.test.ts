// Detached operations and held resources: several kinds of long-lived work, none of them a download
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { afterEach, describe, it } from "node:test";
import { setTimeout as sleep, setImmediate as turn } from "node:timers/promises";

import * as z from "zod";

import { createGuard } from "#lib/zod-guard.ts";
import { operations, runDetached } from "#native/operations/detached.ts";
import { holdResource } from "#native/operations/resource.ts";
import { operationsHost, shutdownOperations } from "#native/operations/store.ts";
import { AbortCause, Continuity, Reuse } from "#shared/native/operations/types.ts";
import { publishSessionRegistry } from "#testing/operations/session-registry.ts";

const isText = createGuard(z.string());
const isCount = createGuard(z.number());
const isSession = createGuard(z.object({ token: z.string() }));
const isChild = createGuard(z.object({ pid: z.number() }));

afterEach(() => {
  shutdownOperations();
});

describe("runDetached", () => {
  it("a stream consumer reports through a typed port and resolves", async () => {
    const handle = runDetached({
      name: "stream",
      async task({ post }) {
        let total = 0;
        for await (const chunk of [1, 2, 3]) {
          total += chunk;
          post(total);
        }
        return total;
      }
    });
    assert.equal(await handle.done, 6);
    assert.equal(handle.port(isCount).latest(), 6);
    assert.equal(operations.running("stream"), undefined);
  });

  it("a poller loop stops only on cancel, and new code finds it by name", async () => {
    let ticks = 0;
    runDetached({
      name: "poll",
      async task({ signal }) {
        while (!signal.aborted) {
          ticks += 1;
          await turn();
        }
        return signal.reason;
      }
    });
    // "New code" after a swap: a lookup by name, not a handle
    const found = operations.running("poll");
    assert.ok(found);
    await sleep(5);
    found.cancel();
    assert.equal(await found.done, AbortCause.USER);
    assert.ok(ticks > 0);
  });

  it("reuse by name returns the running operation instead of a second", async () => {
    const gate = Promise.withResolvers<string>();
    let starts = 0;
    function task() {
      starts += 1;
      return gate.promise;
    }
    const reuseOptions = {
      name: "sync",
      task,
      reuse: Reuse.BY_NAME,
      isResult: isText
    };
    const first = runDetached(reuseOptions);
    const second = runDetached(reuseOptions);
    assert.equal(second.isReused, true);
    assert.equal(second.id, first.id);
    gate.resolve("ok");
    assert.equal(await second.done, "ok");
    assert.equal(starts, 1);
    assert.equal(
      runDetached({
        name: "sync",
        task: async () => "again"
      }).isReused,
      false
    );
  });

  it("a child process session is aborted by the max-hold, not by a swap", async () => {
    const handle = runDetached({
      name: "child",
      maxMinutes: 0.001,
      task: ({ signal }) =>
        new Promise<string>(resolve => {
          const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { signal });
          child.once("error", () => resolve(String(signal.reason)));
          child.once("exit", () => resolve(String(signal.reason)));
        })
    });
    assert.equal(await handle.done, AbortCause.MAX_HOLD);
  });

  it("the end of the extension aborts, a swap (a fresh import of the module) does not", async () => {
    const handle = runDetached({
      name: "loop",
      task: ({ signal }) => new Promise(resolve => signal.addEventListener("abort", () => resolve(signal.reason)))
    });
    const swapped = await import(`#native/operations/detached.ts?swap=${Date.now()}`);
    assert.equal(swapped.operations.running("loop")?.id, handle.id);
    assert.equal(shutdownOperations(), 1);
    assert.equal(await handle.done, AbortCause.SHUTDOWN);
  });

  it("a port rejects values of a shape its guard does not accept", async () => {
    const handle = runDetached({
      name: "shape",
      async task({ post }) {
        post("not a number");
        post(7);
        return undefined;
      }
    });
    await handle.done;
    const seen: number[] = [];
    handle.port(isCount).subscribe(value => seen.push(value));
    assert.deepEqual(seen, [7]);
    assert.equal(handle.port(isSession).latest(), undefined);
  });
});

describe("holdResource", () => {
  function child() {
    return {
      name: "proc",
      isResource: isChild,
      open: () => ({
        pid: spawn(process.execPath, ["-e", ""]).pid ?? 0
      }),
      close: () => undefined
    };
  }

  it("KEEP gives the next generation the same resource", async () => {
    const first = await holdResource({
      ...child(),
      continuity: Continuity.KEEP
    });
    const next = await holdResource({
      ...child(),
      continuity: Continuity.KEEP
    });
    assert.equal(next.isTaken, true);
    assert.equal(next.resource, first.resource);
  });

  it("TRANSFER carries typed session state to the next generation", async () => {
    const spec = {
      name: "session",
      continuity: Continuity.TRANSFER,
      isResource: isSession,
      open: () => ({ token: "t1" }),
      close: () => undefined
    };
    const old = await holdResource(spec);
    old.port(isSession).post({ token: "resumed" });
    const next = await holdResource(spec);
    assert.equal(next.isTaken, true);
    assert.deepEqual(next.port(isSession).latest(), { token: "resumed" });
  });

  it("CLOSE_ON_SWAP closes at the swap, and release closes once", async () => {
    let closed = 0;
    const registry = publishSessionRegistry();
    const held = await holdResource({
      ...child(),
      continuity: Continuity.CLOSE_ON_SWAP,
      close() {
        closed += 1;
      }
    });
    registry.swapped({
      scope: undefined,
      generation: 1,
      next: 2
    });
    await turn();
    assert.equal(closed, 1);
    const again = await holdResource({
      ...child(),
      continuity: Continuity.CLOSE_ON_SWAP
    });
    assert.equal(again.isTaken, false);
    assert.notEqual(held.resource, again.resource);
    await again.release();
    assert.equal(operationsHost().running().length, 0);
  });
});

describe("concurrent callers of one resource", () => {
  it("two that ask while it opens get the same one, opened once", async () => {
    const gate = Promise.withResolvers<{ pid: number }>();
    let opened = 0;
    const spec = {
      name: "slow",
      continuity: Continuity.KEEP,
      isResource: isChild,
      open() {
        opened += 1;
        return gate.promise;
      },
      close: () => undefined
    };
    const both = Promise.all([holdResource(spec), holdResource(spec)]);
    gate.resolve({ pid: 1 });
    const [first, second] = await both;
    assert.equal(opened, 1);
    assert.equal(first.resource, second.resource);
    assert.deepEqual([first.isTaken, second.isTaken], [false, true]);
  });

  it("one ended while it opens is closed once it is open", async () => {
    const gate = Promise.withResolvers<{ pid: number }>();
    const closed = Promise.withResolvers<number>();
    const held = holdResource({
      name: "late",
      continuity: Continuity.KEEP,
      isResource: isChild,
      open: () => gate.promise,
      close: ({ pid }) => closed.resolve(pid)
    });
    shutdownOperations();
    gate.resolve({ pid: 7 });
    await held;
    assert.equal(await closed.promise, 7);
  });
});
