import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { createContext, runInContext } from "node:vm";

import { bundleSideEntries } from "#commands/build/side/bundle.ts";
import { devConfigSchema } from "#shared/config.ts";
import { sideEntrypointsOf } from "#shared/side-entries.ts";
import { extensionFixture } from "#testing/build/built-extension.ts";

const ENTRY = "entrypoints/math.preview.ts";

/** A preview script that waits before it is done. */
function waiting(label: string) {
  return [
    `Object(globalThis).log.push(await Promise.resolve("run ${label}"));`,
    `export function dispose() { Object(globalThis).log.push("dispose ${label}"); }`,
    ""
  ].join("\n");
}

test("a preview script with a top-level await is swapped as any other", async context => {
  const root = extensionFixture({
    context,
    manifest: {
      main: undefined,
      browser: undefined,
      contributes: {
        "markdown.previewScripts": ["./out/preview/math.js"]
      }
    },
    files: {
      [ENTRY]: waiting("first")
    }
  });
  async function bundle() {
    await bundleSideEntries({
      root,
      config: devConfigSchema.parse({}),
      entries: sideEntrypointsOf(root),
      isDev: true
    });
  }
  class Script {
    src = "";
    nonce = "";
    addEventListener() {}
  }
  const appended: Script[] = [];
  const log: string[] = [];
  const document: { currentScript: Script | null } & Record<string, unknown> = {
    currentScript: null,
    createElement: () => new Script(),
    head: {
      append: (script: Script) => appended.push(script)
    },
    querySelectorAll: () => []
  };
  const page = createContext({
    log,
    URL,
    console,
    HTMLScriptElement: Script,
    setTimeout: () => 0,
    document
  });
  /** Runs a file of the preview as a page does, which names the script only until its first await. */
  async function run(file: string) {
    document.currentScript = Object.assign(new Script(), {
      src: `https://file.test/out/preview/${file}`,
      nonce: "n1"
    });
    runInContext(readFileSync(path.join(root, "out/preview", file), "utf8"), page);
    document.currentScript = null;
    await setImmediate();
  }

  await bundle();
  await run("math.js");
  await run("math.version.js");
  assert.match(appended[0]?.src ?? "", /math\.version\.js\?t=/u);

  writeFileSync(path.join(root, ENTRY), waiting("second"));
  await bundle();
  await run("math.version.js");
  assert.match(appended[1]?.src ?? "", /math\.js\?v=\w+$/u);
  assert.equal(appended[1]?.nonce, "n1");
  await run("math.js");
  assert.deepEqual(log, ["run first", "dispose first", "run second"]);
});
