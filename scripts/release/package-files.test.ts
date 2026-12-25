// The npm tarball ships no test code: a fake host or the cases of a test import what only a checkout has
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const PACKAGE_FOLDER = fileURLToPath(new URL("../..", import.meta.url));
const PACKED_LINE = /^packed \S+ (?<file>.+)$/gmu;
const TEST_CODE = /(?:^|\/)(?:testing|conformance)\/|\/fake-[^/]+$|\.test\.[cm]?[jt]s$/u;

test("the tarball holds the command line and no test code", () => {
  const { stdout, status } = spawnSync("bun", ["pm", "pack", "--dry-run", "--ignore-scripts"], {
    cwd: PACKAGE_FOLDER,
    encoding: "utf8",
    env: {
      ...process.env,
      NO_COLOR: "1",
      FORCE_COLOR: "0"
    }
  });
  assert.equal(status, 0);
  const files = Array.from(stdout.matchAll(PACKED_LINE), ({ groups }) => groups?.["file"] ?? "");
  assert.ok(files.includes("src/cli.ts"));
  assert.deepEqual(
    files.filter(file => TEST_CODE.test(file)),
    []
  );
});
