// A pending timer whose callback is an export is handed to the next version of the module: it fires once, at its
// due time, into the new version's callback, and the new version's own setup of it does not arm it a second time
import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import { createLiveApi } from "#runtime/live-api.ts";
import { createWebRunner } from "#runtime/web/runner.ts";
import { createFakeVscode } from "#testing/runtime/fake-vscode.ts";

const MODULE = "/extension/lib/later.ts";
const DUE_MILLISECONDS = 80;
const MARGIN_MILLISECONDS = 200;
const INTERVAL_MILLISECONDS = 40;

function setup({
  context,
  isSetupAgain = true,
  isInterval = false
}: {
  context: { after(callback: () => void): void };
  isSetupAgain?: boolean;
  isInterval?: boolean;
}) {
  const { module: vscode } = createFakeVscode();
  const live = createLiveApi({
    vscode,
    swapMessage: "swap"
  });
  context.after(() => live.dispose());
  const fired: string[] = [];
  let version = 1;
  const runner = createWebRunner({
    fetchModule: async () => `
      function tick() { globalThis.timerHandoverLog.push("v${version}"); }
      __vite_ssr_exportName__("tick", () => tick);
      ${version === 1 || isSetupAgain ? `${isInterval ? `setInterval(tick, ${INTERVAL_MILLISECONDS});` : `setTimeout(tick, ${DUE_MILLISECONDS});`}` : ""}`,
    fetchDependency: () => Promise.reject(new Error("no dependencies here")),
    resolveComputed: async () => undefined,
    api: live.api,
    preamble: "",
    fetch: globalThis.fetch,
    handles: live.handles
  });
  Object.assign(globalThis, { timerHandoverLog: fired });
  return {
    fired,
    runner,
    next() {
      version += 1;
    }
  };
}

test("a pending timeout fires once, into the new version, and is not armed again by its setup", async context => {
  const { fired, runner, next } = setup({ context });
  await runner.import(MODULE);
  runner.evaluatedModules.invalidateModule({ id: MODULE });
  next();
  await runner.import(MODULE);
  await delay(DUE_MILLISECONDS + MARGIN_MILLISECONDS);
  assert.deepEqual(fired, ["v2"]);
});

test("a pending timeout whose setup does not run again still fires once, into the new version", async context => {
  const { fired, runner, next } = setup({
    context,
    isSetupAgain: false
  });
  await runner.import(MODULE);
  runner.evaluatedModules.invalidateModule({ id: MODULE });
  next();
  await runner.import(MODULE);
  await delay(DUE_MILLISECONDS + MARGIN_MILLISECONDS);
  assert.deepEqual(fired, ["v2"]);
});

test("an interval keeps its period over a swap and calls the new version from its next tick", async context => {
  const { fired, runner, next } = setup({
    context,
    isInterval: true
  });
  await runner.import(MODULE);
  await delay(INTERVAL_MILLISECONDS * 2.5);
  runner.evaluatedModules.invalidateModule({ id: MODULE });
  next();
  await runner.import(MODULE);
  fired.length = 0;
  await delay(INTERVAL_MILLISECONDS * 5.5);
  assert.ok(fired.every(entry => entry === "v2"));
  // One interval, not two: five periods give about five ticks
  assert.ok(fired.length >= 3 && fired.length <= 6, `${fired.length} ticks`);
});
