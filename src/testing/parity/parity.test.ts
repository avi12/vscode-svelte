// The parity map stays whole: every VS Code member has a row, no row names what is gone, no claim of an implementation
// is false, and each row keeps the order web standard, `chrome.*`, as is
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const REPOSITORY = new URL("../../../", import.meta.url);

test("the parity map matches the types, the exports and PARITY.md", () => {
  const { status, stderr } = spawnSync(
    "cargo",
    ["run", "--quiet", "--manifest-path", "tooling/Cargo.toml", "-p", "vscode-dev", "--", "parity", "--check"],
    {
      cwd: fileURLToPath(REPOSITORY),
      encoding: "utf8"
    }
  );

  assert.equal(status, 0, stderr);
});
