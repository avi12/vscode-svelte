import assert from "node:assert/strict";
import { test } from "node:test";

import { publishExtension } from "./command.ts";

test("publishing builds first, then passes the arguments on to vsce", async () => {
  const steps: unknown[] = [];
  const status = await publishExtension({
    root: "extension",
    vsceArguments: ["minor", "--pre-release"],
    build: async () => steps.push("build"),
    async runVsce(run) {
      steps.push(run);
      return 2;
    }
  });

  assert.equal(status, 2);
  assert.deepEqual(steps, [
    "build",
    {
      root: "extension",
      args: ["publish", "--no-dependencies", "minor", "--pre-release"]
    }
  ]);
});

test("a failed build publishes nothing", async () => {
  let isPublished = false;
  await assert.rejects(
    publishExtension({
      root: "extension",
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
