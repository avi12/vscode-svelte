import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

import { ensureServerBinary } from "./native-binary.ts";

const workspace = mkdtempSync(path.join(tmpdir(), "vscode-hot-binary-"));
after(() =>
  rmSync(workspace, {
    recursive: true,
    force: true
  })
);
const executable = process.platform === "win32" ? "vscode-hot.exe" : "vscode-hot";

test("says why it cannot be built, then builds it once", () => {
  assert.throws(
    () =>
      ensureServerBinary({
        env: {},
        workspace,
        cargo: () => ({
          status: null,
          error: new Error("ENOENT")
        })
      }),
    /rustup\.rs/u
  );
  assert.throws(
    () =>
      ensureServerBinary({
        env: {},
        workspace,
        cargo: () => ({ status: 1 })
      }),
    /intellij-svelte/u
  );
  const binary = path.join(workspace, "target", "release", executable);
  const built = ensureServerBinary({
    env: {},
    workspace,
    cargo() {
      mkdirSync(path.dirname(binary), { recursive: true });
      writeFileSync(binary, "");
      return { status: 0 };
    }
  });
  assert.equal(built, binary);
  assert.equal(
    ensureServerBinary({
      env: {},
      workspace,
      cargo: () => assert.fail("built again")
    }),
    binary
  );
});

test("never builds in the place of a named binary", () => {
  assert.throws(
    () =>
      ensureServerBinary({
        env: {
          VSCODE_SVELTE_HOT: path.join(workspace, "absent")
        },
        workspace,
        cargo: () => assert.fail("built")
      }),
    /VSCODE_SVELTE_HOT names/u
  );
});
