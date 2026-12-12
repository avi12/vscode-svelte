import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";

import { publishExtension } from "./command.ts";

/** A ZIP with no entries: its end of central directory record alone. */
const EMPTY_ZIP = Buffer.from("504b0506000000000000000000000000000000000000", "hex");

/** An extension folder, which the plan runs in. */
function extensionFolder(context: TestContext) {
  const root = mkdtempSync(path.join(tmpdir(), "vscode-svelte-publish-"));
  context.after(() =>
    rmSync(root, {
      recursive: true,
      force: true
    })
  );
  return root;
}

test("publishing builds first, then passes the arguments on to vsce", async context => {
  const root = extensionFolder(context);
  const steps: unknown[] = [];
  const status = await publishExtension({
    root,
    vsceArguments: ["minor", "--pre-release"],
    async build() {
      steps.push("build");
      return [];
    },
    async runVsce(run) {
      steps.push(run);
      return 2;
    }
  });

  assert.equal(status, 2);
  assert.deepEqual(steps, [
    "build",
    {
      root,
      args: ["publish", "--no-dependencies", "minor", "--pre-release"]
    }
  ]);
});

test("a failed build publishes nothing", async context => {
  let isPublished = false;
  await assert.rejects(
    publishExtension({
      root: extensionFolder(context),
      vsceArguments: [],
      build: () => Promise.reject(new Error("broken")),
      async runVsce() {
        isPublished = true;
        return 0;
      }
    }),
    /broken/
  );
  assert.equal(isPublished, false);
});

test("with a TypeScript server plugin, the package is made first and published as made", async context => {
  const root = extensionFolder(context);
  const folder = path.join(root, "node_modules", "hints");
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, "index.js"), "");
  writeFileSync(path.join(folder, "package.json"), "{}");
  const runs: string[][] = [];
  await publishExtension({
    root,
    vsceArguments: ["--target=win32-x64", "--pre-release", "--skip-duplicate"],
    build: async () => [path.join(folder, "index.js")],
    async runVsce({ args }) {
      runs.push(args);

      if (args[0] === "package") {
        writeFileSync(path.join(args.at(-1) ?? "", "hints.vsix"), EMPTY_ZIP);
      }

      return 0;
    }
  });

  const [packaging = [], publishing = []] = runs;
  assert.deepEqual(packaging.slice(0, -1), [
    "package",
    "--no-dependencies",
    "--target",
    "win32-x64",
    "--pre-release",
    "--out"
  ]);
  assert.deepEqual(publishing.slice(0, 3), ["publish", "--no-dependencies", "--packagePath"]);
  assert.deepEqual(publishing.slice(4), ["--pre-release", "--skip-duplicate"]);
});
