// An operation that settles while its generation is being stopped must still release the old module
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { setImmediate as turn } from "node:timers/promises";

import type * as generationsModule from "#runtime/host/generations.cjs";
import { createGenerationClock } from "#runtime/relay/generation-clock.cjs";

const { createGenerations }: typeof generationsModule = createRequire(import.meta.url)("#runtime/host/generations.cjs");

const ENTRY = {
  name: "main",
  file: path.resolve("/ext/main.ts")
};

test("one that settles between the stop's look and its watch does not leave deactivate waiting", async () => {
  const context = JSON.parse("{}");
  context.subscriptions = [];
  const operation = {
    id: "1",
    name: "quick",
    scope: ENTRY.name,
    generation: 0,
    kind: "progress",
    origin: "command.quick",
    startedAt: Date.now()
  };
  let looks = 0;
  let deactivated = 0;
  const generations = createGenerations({
    context,
    clock: createGenerationClock(),
    live: {
      api: {},
      wrapContext: () => context,
      runInScope: ({ task }) => task(),
      disposeGeneration: () => [],
      adoptViews: async () => []
    },
    log: () => undefined,
    // Open at the first look, gone by the time it is watched, and it never says so
    operations: {
      running: () => (looks++ === 0 ? [operation] : []),
      onSettled: () => () => undefined
    }
  });
  await generations.switchTo({
    entrypoint: ENTRY,
    exported: {
      default: {
        kind: "extension",
        activate: () => undefined,
        deactivate() {
          deactivated += 1;
        }
      }
    }
  });
  await generations.stop(ENTRY.name);
  await turn();
  assert.equal(deactivated, 1);
});
