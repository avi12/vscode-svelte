import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { installRuntime } from "#testing/runtime/compiled-runtime.ts";

const RELOADS = 20;

/**
 * Requires the compiled live API anew `reloads` times, as the runtime does after an edit, in a plain Node: this test
 * process loads `.ts` as ECMAScript, which Node never unloads. Prints how many versions survive collection.
 */
const PROBE = `
const path = require("node:path");
const v8 = require("node:v8");
const vm = require("node:vm");
v8.setFlagsFromString("--expose-gc");
const collectGarbage = vm.runInNewContext("gc");
const [runtime, reloads, isPruned] = process.argv.slice(1);
const liveApi = path.join(runtime, "live-api.cjs");
const children = path.join(runtime, "host", "guard", "children.cjs");
// Stands for the loader, which lives in the cache as long as the window
const importer = path.join(runtime, "..", "importer.cjs");
require("node:fs").writeFileSync(importer, "module.exports = file => require(file);");
const load = require(importer);
const versions = [];
for (let reload = 0; reload < Number(reloads); reload++) {
  for (const file of Object.keys(require.cache)) {
    if (file.startsWith(runtime)) delete require.cache[file];
  }
  versions.push(new WeakRef(load(liveApi)));
  if (isPruned === "true") require(children).forgetReplacedChildren();
}
(async () => {
  for (let round = 0; round < 5; round++) {
    collectGarbage();
    await new Promise(resolve => setImmediate(resolve));
  }
  process.stdout.write(String(versions.filter(version => version.deref() !== undefined).length));
})();
`;

function survivors({ runtime, isPruned }: { runtime: string; isPruned: boolean }) {
  const output = execFileSync(process.execPath, ["-e", PROBE, runtime, String(RELOADS), String(isPruned)], {
    encoding: "utf8",
    env: {
      ...process.env,
      NODE_OPTIONS: ""
    }
  });
  return Number(output);
}

test("loading the runtime anew many times keeps only the newest version, as Node alone would keep every one", () => {
  const runtime = path.join(mkdtempSync(path.join(tmpdir(), "vscode-svelte-retention-")), "runtime") + path.sep;
  installRuntime(runtime);
  assert.equal(
    survivors({
      runtime,
      isPruned: false
    }),
    RELOADS
  );
  assert.equal(
    survivors({
      runtime,
      isPruned: true
    }),
    1
  );
});
