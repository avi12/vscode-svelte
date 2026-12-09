// The hot matrix of the tracked `vscode`: editing a host module that uses it, and swapping, leaves one registration
import assert from "node:assert/strict";
import { test } from "node:test";

import { createTrackedVscode } from "#runtime/host/vscode/index.ts";
import type { TrackedVscode } from "#runtime/host/vscode/index.ts";
import { createFake } from "#testing/runtime/tracked-vscode/fake.ts";

type Fake = ReturnType<typeof createFake>["real"];

test("editing a host module and swapping leaves exactly one command and one theme listener", () => {
  const fake = createFake();
  const calls: string[] = [];
  const editions = [1, 2, 3].map(edition => (vscode: Fake) => {
    vscode.commands.registerCommand("hot.run", () => calls.push(`edition ${edition}`));
    vscode.window.onDidChangeActiveColorTheme(() => calls.push(`theme ${edition}`));
  });

  let running: TrackedVscode<Fake> | undefined;
  for (const edition of editions) {
    running?.dispose();
    running = createTrackedVscode(fake.real);
    edition(running.vscode);
    assert.equal(fake.commands.size, 1);
    assert.equal(fake.listeners.size, 1);
  }

  fake.fire(1);
  assert.deepEqual(calls, ["theme 3"]);
  assert.equal(running?.tracker.size(), 2);
  running?.dispose();
  assert.equal(fake.commands.size, 0);
  assert.equal(fake.listeners.size, 0);
});
