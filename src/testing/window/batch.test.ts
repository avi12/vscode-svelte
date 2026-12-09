// A burst of file events reaches a page once each, after the burst

import assert from "node:assert/strict";
import { mock, test } from "node:test";

import { BATCH_MILLISECONDS, createBatcher } from "#webview/window/host/watching/batch.ts";

test("a repeated event is one, a burst is one batch in first-seen order, and a dropped one never comes", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const batches: string[][] = [];
  const batcher = createBatcher<string>({ flush: events => batches.push(events) });
  batcher.add({
    key: "deleted:a",
    event: "deleted a"
  });
  batcher.add({
    key: "created:b",
    event: "created b"
  });
  mock.timers.tick(BATCH_MILLISECONDS - 1);
  batcher.add({
    key: "deleted:a",
    event: "deleted a"
  });
  mock.timers.tick(BATCH_MILLISECONDS - 1);
  assert.deepEqual(batches, [], "a steady burst is waited out");
  mock.timers.tick(1);
  assert.deepEqual(batches, [["deleted a", "created b"]]);
  batcher.add({
    key: "changed:c",
    event: "changed c"
  });
  batcher.dispose();
  mock.timers.tick(BATCH_MILLISECONDS);
  assert.equal(batches.length, 1);
  mock.timers.reset();
});
