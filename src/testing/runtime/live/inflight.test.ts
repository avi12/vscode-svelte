// What a swap leaves alone: a language server child and a debug adapter session held as resources over two swaps that
// end with their session, and a request whose live reader keeps it over a swap
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { afterEach, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import * as z from "zod";

import { createGuard } from "#lib/zod-guard.ts";
import { invoke, retiredUnlessPending } from "#runtime/live/operations/invocations.ts";
import { createGenerationClock } from "#runtime/relay/generation-clock.ts";
import { createStore } from "#runtime/swap/kernel.ts";
import { Continuity } from "#shared/native/operations/types.ts";
import { useSessionVscode } from "#testing/operations/fake-session.ts";

const registry = useSessionVscode();
const { holdResource } = await import("#native/operations/resource.ts");
const { operationsHost, shutdownOperations } = await import("#native/operations/store.ts");
const SCOPE = "extension";
const ECHO = "process.stdin.on('data', chunk => process.stdout.write(chunk))";

const isChild = createGuard(z.custom<ReturnType<typeof spawn>>(value => value instanceof Object && "pid" in value));
const isSessionState = createGuard(z.object({ step: z.number() }));

function swap(generation: number) {
  registry.swapped({
    scope: SCOPE,
    generation,
    next: generation + 1
  });
}

async function echoes({ child, text }: { child: ReturnType<typeof spawn>; text: string }) {
  const answer = once(child.stdout ?? process.stdin, "data");
  child.stdin?.write(text);
  const [chunk] = await answer;
  return String(chunk);
}

afterEach(() => {
  shutdownOperations();
});

describe("resources over swaps", () => {
  it("a language server child answers after two swaps, and ends with the session", async () => {
    function open() {
      return holdResource({
        name: "language-server",
        continuity: Continuity.KEEP,
        isResource: isChild,
        open: () => spawn(process.execPath, ["-e", ECHO]),
        close(child) {
          child.kill();
        }
      });
    }
    const first = await open();
    assert.equal(
      await echoes({
        child: first.resource,
        text: "one"
      }),
      "one"
    );
    swap(1);
    swap(2);
    const next = await open();
    assert.equal(next.isTaken, true);
    assert.equal(next.resource.pid, first.resource.pid);
    assert.equal(
      await echoes({
        child: next.resource,
        text: "two"
      }),
      "two"
    );
    const exited = once(first.resource, "exit");
    await next.release();
    await exited;
    assert.equal(operationsHost().running().length, 0);
  });

  it("a debug adapter session carries its state over two swaps and ends with the session", async () => {
    const spec = {
      name: "debug:session-1",
      continuity: Continuity.TRANSFER,
      isResource: isChild,
      open: () => spawn(process.execPath, ["-e", ECHO]),
      close(child: ReturnType<typeof spawn>) {
        child.kill();
      }
    };
    const first = await holdResource(spec);
    first.port(isSessionState).post({ step: 1 });
    swap(1);
    const second = await holdResource(spec);
    second.port(isSessionState).post({ step: 2 });
    swap(2);
    const third = await holdResource(spec);
    assert.equal(third.isTaken, true);
    assert.deepEqual(third.port(isSessionState).latest(), { step: 2 });
    assert.equal(
      await echoes({
        child: third.resource,
        text: "step"
      }),
      "step"
    );
    const exited = once(first.resource, "exit");
    // The debug session ended
    await third.release();
    await exited;
    assert.equal(operationsHost().running().length, 0);
  });

  it("a server that closes on swap ends at the first one", async () => {
    let closed = 0;
    await holdResource({
      name: "temporary",
      continuity: Continuity.CLOSE_ON_SWAP,
      isResource: isChild,
      open: () => spawn(process.execPath, ["-e", ECHO]),
      close(child) {
        closed += 1;
        child.kill();
      }
    });
    swap(1);
    await sleep(5);
    assert.equal(closed, 1);
  });
});

describe("a request with a live reader", () => {
  it("is not retired while the call that made it is pending, and is once the call settled", async () => {
    const clock = createGenerationClock(createStore());
    const tag = {
      scope: SCOPE,
      generation: clock.next()
    };
    const gate = Promise.withResolvers<void>();
    let isRetired: (() => boolean) | undefined;
    const call = invoke({
      label: "download",
      scope: SCOPE,
      async task() {
        isRetired = retiredUnlessPending(() => clock.isRetired(tag));
        await gate.promise;
      }
    });
    clock.retire({
      scope: SCOPE,
      generation: tag.generation + 1
    });
    assert.equal(clock.isRetired(tag), true);
    assert.equal(isRetired?.(), false);
    gate.resolve();
    await call;
    assert.equal(isRetired?.(), true);
  });
});
