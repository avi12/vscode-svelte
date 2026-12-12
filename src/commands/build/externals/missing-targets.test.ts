import assert from "node:assert/strict";
import { test } from "node:test";

import { PLATFORM_TARGETS } from "#shared/native/platforms.ts";

import { missingTargets, missingTargetsWarning } from "./missing-targets.ts";

test("a build with every platform's files lacks none", () => {
  assert.deepEqual(missingTargets(PLATFORM_TARGETS), []);
  assert.deepEqual(
    missingTargetsWarning({
      names: ["a"],
      present: PLATFORM_TARGETS
    }),
    []
  );
});

test("a build with this machine's files alone names the other platforms", () => {
  assert.deepEqual(
    missingTargets(["win32-x64"]),
    PLATFORM_TARGETS.filter(target => target !== "win32-x64")
  );
  const [warning] = missingTargetsWarning({
    names: ["esbuild"],
    present: ["win32-x64"]
  });
  assert.match(warning ?? "", /esbuild.*linux-arm64.*--os/);
});

test("no native packages, no warning", () => {
  assert.deepEqual(
    missingTargetsWarning({
      names: [],
      present: ["win32-x64"]
    }),
    []
  );
});
