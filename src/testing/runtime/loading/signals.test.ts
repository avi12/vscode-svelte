import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";

import { listenForSignals } from "#runtime/host/signals.cjs";

const DEADLINE_MILLISECONDS = 5000;

test("only a signal written after the start is obeyed, each by its name", async context => {
  const folder = mkdtempSync(path.join(tmpdir(), "vscode-svelte-signal-"));
  const file = path.join(folder, "signal");
  writeFileSync(file, "reconfigure 1");
  const ran: unknown[] = [];
  const stop = listenForSignals({
    onReconfigure: options => ran.push(options),
    onReplace: () => ran.push("replaced"),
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

  writeFileSync(file, `reconfigure 22\n{"origin":"http://localhost:5000"}`);
  const deadline = Date.now() + DEADLINE_MILLISECONDS;
  while (ran.length === 0 && Date.now() < deadline) {
    await pause(50);
  }
  assert.deepEqual(ran, [{ origin: "http://localhost:5000" }]);

  writeFileSync(file, "replace 333");
  while (ran.length === 1 && Date.now() < deadline) {
    await pause(50);
  }
  assert.deepEqual(ran, [{ origin: "http://localhost:5000" }, "replaced"]);
});
