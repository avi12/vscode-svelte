import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";

import { listenForSignals } from "#runtime/host/signals.cjs";

const DEADLINE_MILLISECONDS = 5000;

test("only a signal written after the start starts the modules anew", async context => {
  const folder = mkdtempSync(path.join(tmpdir(), "vscode-svelte-signal-"));
  const file = path.join(folder, "signal");
  writeFileSync(file, "reconfigure 1");
  const ran: number[] = [];
  const stop = listenForSignals({
    onReconfigure: () => ran.push(Date.now()),
    log() {},
    file
  });
  context.after(() => {
    stop();
    rmSync(folder, {
      recursive: true,
      force: true
    });
  });

  writeFileSync(file, "reconfigure 22");
  const deadline = Date.now() + DEADLINE_MILLISECONDS;
  while (ran.length === 0 && Date.now() < deadline) {
    await pause(50);
  }
  assert.equal(ran.length, 1);
});
