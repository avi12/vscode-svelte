import assert from "node:assert/strict";
import { setImmediate as nextTurn } from "node:timers/promises";

import { createLiveApi } from "#runtime/live-api.cjs";
import { createFakeVscode } from "#testing/runtime/fake-vscode.ts";

const SCOPE = "background";

/** A live API on a fake VS Code, with what the host does around a hot swap. */
export function setUpLive() {
  const fake = createFakeVscode();
  const live = createLiveApi({
    vscode: fake.module,
    swapMessage: "liveSwap"
  });
  /** One generation's code, run as the entrypoint's. */
  function run<T>(task: () => T) {
    return live.runInScope({
      scope: SCOPE,
      task
    });
  }
  /** What the host does between an edit and the new code. */
  async function endGeneration() {
    assert.deepEqual(live.disposeGeneration(SCOPE), []);
    await nextTurn();
  }
  async function endSwap() {
    assert.deepEqual(await live.adoptViews(), []);
    await nextTurn();
  }
  return {
    fake,
    api: live.api,
    handles: live.handles,
    run,
    endGeneration,
    endSwap
  };
}
