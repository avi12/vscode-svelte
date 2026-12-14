import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";

import { ASSETS_FILE, HOT_FOLDER } from "#runtime/companions/files.ts";
import { POLL_MILLISECONDS } from "#runtime/companions/poll-file.ts";
import { planKey } from "#runtime/web/protocol.ts";

import { createEventQueue } from "./bridge/events.ts";
import { watchStaged } from "./staged.ts";

test("tells a web extension host of the files copied into its folder", async context => {
  const folder = mkdtempSync(path.join(tmpdir(), "vscode-svelte-staged-"));
  mkdirSync(path.join(folder, HOT_FOLDER));
  const events = createEventQueue({
    plan: "",
    entrypoints: () => []
  });
  const copied = Promise.withResolvers<void>();
  const stop = watchStaged({
    stage: {
      folder,
      extensionsDir: folder
    },
    onBundles: () => assert.fail("no bundle was announced"),
    onAssets(files) {
      events.assetsChanged(files);
      copied.resolve();
    }
  });
  context.after(() => {
    stop();
    rmSync(folder, {
      recursive: true,
      force: true
    });
  });
  // The poller takes the file's first stat asynchronously; a write before it is the file as it was
  await pause(POLL_MILLISECONDS * 2);
  writeFileSync(path.join(folder, HOT_FOLDER, ASSETS_FILE), JSON.stringify({ files: ["media/icon.svg"] }));
  await copied.promise;
  const event = await events.next({
    known: events.epoch,
    heldPlan: planKey(""),
    async settled() {}
  });
  assert.equal(event.type, "assets");
  assert.deepEqual(event.ids, ["media/icon.svg"]);
});
