import assert from "node:assert/strict";
import { test } from "node:test";

import { createWaiting } from "./waiting.ts";

test("an import on hold lets the next one start, and its failure is the importer's", async () => {
  const [importer, imported] = [createWaiting(), createWaiting()];
  const { promise: done, reject } = Promise.withResolvers<void>();
  assert.equal(imported.ready(true), undefined);
  await importer.start({
    done,
    isOnHold: imported.isOnHold
  });
  const waited = importer.ready(false);
  // Whoever imports the importer goes on too
  await importer.isOnHold;
  reject(new Error("late"));
  await assert.rejects(async () => waited, /late/u);
});

test("a failure of an import that was on hold before is not lost", async () => {
  const [importer, imported] = [createWaiting(), createWaiting()];
  imported.ready(true);
  await imported.isOnHold;
  await importer.start({
    done: Promise.resolve().then(() => {
      throw new Error("no such export");
    }),
    isOnHold: imported.isOnHold
  });
  await assert.rejects(async () => importer.ready(false), /no such export/u);
});
