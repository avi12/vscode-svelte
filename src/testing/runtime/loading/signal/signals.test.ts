import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { listenForSignals, parseSignal, POLL_MILLISECONDS as POLL } from "#runtime/host/signal/signals.ts";

const DEADLINE_MILLISECONDS = 5000;
const FIXTURES = fileURLToPath(new URL("../../../../../tooling/contract/signal", import.meta.url));

function read(file: string) {
  return readFileSync(path.join(FIXTURES, file), "utf8");
}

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

  // The poller takes the file's first stat asynchronously; a write before it is the file as it was
  await pause(POLL * 2);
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

test("a signal reads the same from the older lines and from the JSON envelope, as the fixtures say", () => {
  const expected: Record<string, { change: unknown }> = JSON.parse(read("expected.json"));
  assert.deepEqual(Object.keys(expected), ["reconfigure", "replace-swap", "replace-restart"]);
  for (const [name, signal] of Object.entries(expected)) {
    const { change, ...rest } = signal;
    for (const extension of ["legacy", "json"]) {
      const parsed = parseSignal(read(`${name}.${extension}`));
      assert.deepEqual(
        {
          ...parsed,
          change: parsed?.change ?? null
        },
        {
          ...rest,
          change
        },
        `${name}.${extension}`
      );
    }
  }
});

test("a signal file only partly written is left for the next look", () => {
  assert.equal(parseSignal(read("replace-swap.json").slice(0, 40)), undefined);
});

test("a signal of the JSON envelope is obeyed as the older one is", async context => {
  const folder = mkdtempSync(path.join(tmpdir(), "vscode-svelte-signal-"));
  const file = path.join(folder, "signal");
  writeFileSync(file, "");
  const ran: unknown[] = [];
  const stop = listenForSignals({
    onReconfigure: options => ran.push(["reconfigure", options]),
    onReplace: (options, change) => ran.push(["replace", options, change]),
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

  const text = read("replace-restart.json");
  // Half of it first, as a writer that is not done yet leaves it
  writeFileSync(file, text.slice(0, 50));
  await pause(2 * POLL);
  assert.deepEqual(ran, []);
  writeFileSync(file, text);
  const deadline = Date.now() + DEADLINE_MILLISECONDS;
  while (ran.length === 0 && Date.now() < deadline) {
    await pause(50);
  }
  assert.deepEqual(ran, [
    [
      "replace",
      { origin: "http://localhost:5000" },
      {
        modules: ["runtime/host/changes/plan.cjs"],
        isRestartNeeded: true
      }
    ]
  ]);
});
