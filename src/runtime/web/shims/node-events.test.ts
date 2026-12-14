import assert from "node:assert/strict";
import { EventEmitter as NodeEmitter } from "node:events";
import { test } from "node:test";

import { EventEmitter, once } from "./node-events.ts";

test("orders, counts and removes listeners as Node's emitter does", () => {
  for (const emitterClass of [EventEmitter, NodeEmitter]) {
    const seen: string[] = [];
    const emitter = new emitterClass();
    function first() {
      seen.push("first");
    }

    emitter.on("tick", first);
    emitter.prependListener("tick", () => seen.push("zero"));
    emitter.once("tick", (value: string) => seen.push(`once ${value}`));
    assert.equal(emitter.listenerCount("tick"), 3);
    assert.equal(emitter.emit("tick", "x"), true);
    assert.equal(emitter.emit("tick", "y"), true);
    assert.deepEqual(seen, ["zero", "first", "once x", "zero", "first"]);
    emitter.off("tick", first);
    assert.equal(emitter.listenerCount("tick"), 1);
    assert.deepEqual(emitter.eventNames(), ["tick"]);
    assert.equal(emitter.emit("none"), false);
    emitter.removeAllListeners();
    assert.deepEqual(emitter.eventNames(), []);
  }
});

test("throws an unhandled error, announces listeners, and resolves once()", async () => {
  const emitter = new EventEmitter();
  assert.throws(() => emitter.emit("error", new Error("boom")), /boom/u);
  const announced: unknown[] = [];
  emitter.on("newListener", event => announced.push(event));
  emitter.on("data", () => undefined);
  assert.deepEqual(announced, ["data"]);
  const waiting = once(emitter, "ready");
  emitter.emit("ready", 1, 2);
  assert.deepEqual(await waiting, [1, 2]);
  const failing = once(emitter, "ready");
  emitter.emit("error", new Error("bad"));
  await assert.rejects(failing, /bad/u);
  assert.equal(EventEmitter.EventEmitter, EventEmitter);
});
