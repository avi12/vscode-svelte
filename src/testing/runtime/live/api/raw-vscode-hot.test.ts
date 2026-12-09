// The hot matrix of a host module that uses `vscode` raw: every edit is a new generation, and a swap leaves exactly
// one registration and one listener, with no wrapper of the extension's own
import assert from "node:assert/strict";
import { test } from "node:test";

import { createLiveApi } from "#runtime/live-api.cjs";
import { createFakeVscode } from "#testing/runtime/fake-vscode.ts";

const SWAPS = 5;

test("swapping a host module that registers a raw command and listener leaves one of each", async () => {
  const fake = createFakeVscode();
  const live = createLiveApi({
    vscode: fake.module,
    swapMessage: "liveSwap"
  });
  const calls: string[] = [];
  for (let edition = 1; edition <= SWAPS; edition += 1) {
    live.disposeGeneration();
    live.api.commands.registerCommand("hot.run", () => calls.push(`command ${edition}`));
    live.api.window.onDidChangeActiveColorTheme(() => calls.push(`theme ${edition}`));
    assert.equal(fake.themeChanged.listenerCount, 1);
  }

  fake.themeChanged.fire({});
  await live.api.commands.executeCommand("hot.run");
  assert.deepEqual(calls, [`theme ${SWAPS}`, `command ${SWAPS}`]);
  live.dispose();
  assert.equal(fake.themeChanged.listenerCount, 0);
});
