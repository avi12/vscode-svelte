// The web runner's modules carry their exports as the swapper reads them, so work still running from an old version
// reaches the new one
import assert from "node:assert/strict";
import { test } from "node:test";

import { forwardExports } from "#runtime/host/forward-exports.ts";
import { createLiveApi } from "#runtime/live-api.ts";
import { createWebRunner } from "#runtime/web/runner.ts";
import { createFakeVscode } from "#testing/runtime/fake-vscode.ts";

/** What the module exports as `value`. */
function valueOf(exported: unknown) {
  const holder: { value?: unknown } = exported ?? {};
  return holder.value;
}

const MODULE = "/extension/lib/value.ts";

test("the exports of an old version of a web module answer what the new one exports", async context => {
  const { module: vscode } = createFakeVscode();
  const live = createLiveApi({
    vscode,
    swapMessage: "swap"
  });
  context.after(() => live.dispose());
  let version = 1;
  const runner = createWebRunner({
    fetchModule: async () => `__vite_ssr_exportName__("value", () => ${version});`,
    fetchDependency: () => Promise.reject(new Error("no dependencies here")),
    resolveComputed: async () => undefined,
    api: live.api,
    preamble: "",
    fetch: globalThis.fetch,
    handles: live.handles
  });
  const old = await runner.import(MODULE);
  assert.equal(valueOf(old), 1);
  const { evaluatedModules } = runner;
  const previous = evaluatedModules.getModuleById(MODULE)?.exports;
  evaluatedModules.invalidateModule({ id: MODULE });
  version = 2;
  await runner.import(MODULE);
  forwardExports({
    previous,
    next: evaluatedModules.getModuleById(MODULE)?.exports
  });
  assert.equal(valueOf(old), 2);
});
