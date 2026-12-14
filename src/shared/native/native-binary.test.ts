import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

import { Binary, ensureServerBinary, refreshServerBinaries } from "./native-binary.ts";
import { packagedFolder } from "./package-binaries.ts";
import distribution from "./platforms.json" with { type: "json" };
import { executableName } from "./platforms.ts";

const workspace = mkdtempSync(path.join(tmpdir(), "vscode-hot-binary-"));
after(() =>
  rmSync(workspace, {
    recursive: true,
    force: true
  })
);
writeFileSync(path.join(workspace, "Cargo.toml"), "");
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

test("prefers the binary in the package's bin folder over a build", () => {
  const root = mkdtempSync(path.join(tmpdir(), "vscode-hot-package-"));
  const packaged = path.join(
    packagedFolder({ root }),
    executableName({
      name: "vscode-web",
      platform: process.platform
    })
  );
  mkdirSync(path.dirname(packaged), { recursive: true });
  writeFileSync(packaged, "");
  const found = ensureServerBinary({
    name: "vscode-web",
    env: {},
    workspace,
    root,
    cargo: () => assert.fail("built")
  });
  assert.equal(found, packaged);
  rmSync(root, {
    recursive: true,
    force: true
  });
});

test("the release's archives carry every binary", () => {
  assert.deepEqual(distribution.binaries.toSorted(), Object.values(Binary).toSorted());
});

test("fetches a release's binaries once when the install script did not run, and says why when that fails", () => {
  const root = mkdtempSync(path.join(tmpdir(), "vscode-hot-release-"));
  writeFileSync(path.join(root, "binaries.json"), "{}");
  const bare = mkdtempSync(path.join(tmpdir(), "vscode-hot-bare-"));
  let runs = 0;
  const executableFile = executableName({
    name: "vscode-hot",
    platform: process.platform
  });
  const fetched = ensureServerBinary({
    env: {},
    workspace: bare,
    root,
    install({ root: installed }) {
      runs++;
      mkdirSync(packagedFolder({ root: installed }), { recursive: true });
      writeFileSync(path.join(packagedFolder({ root: installed }), executableFile), "");
      return true;
    },
    cargo: () => assert.fail("built")
  });
  assert.equal(fetched, path.join(packagedFolder({ root }), executableFile));
  assert.equal(runs, 1);
  const failing = mkdtempSync(path.join(tmpdir(), "vscode-hot-failing-"));
  writeFileSync(path.join(failing, "binaries.json"), "{}");
  assert.throws(
    () =>
      ensureServerBinary({
        env: {},
        workspace: bare,
        root: failing,
        install: () => false,
        cargo: () => assert.fail("built")
      }),
    /install-binaries\.mjs/u
  );
  assert.throws(
    () =>
      ensureServerBinary({
        env: {},
        workspace: bare,
        root: bare,
        cargo: () => assert.fail("built")
      }),
    /build it, or set VSCODE_SVELTE_HOT/u
  );
  for (const folder of [root, bare, failing]) {
    rmSync(folder, {
      recursive: true,
      force: true
    });
  }
});

test("builds a linked checkout's binaries anew, and refuses stale ones when it cannot", () => {
  const built: string[][] = [];
  const root = path.join(workspace, "no-package");
  refreshServerBinaries({
    env: {
      VSCODE_SVELTE_HOT: "named"
    },
    workspace,
    root,
    cargo({ args }) {
      built.push(args.filter((_, index) => args[index - 1] === "--package"));
      return { status: 0 };
    }
  });
  assert.deepEqual(built, [["vscode-web", "vscode-dev", "vscode-relay"]]);
  assert.throws(
    () =>
      refreshServerBinaries({
        env: {},
        workspace,
        root,
        cargo: () => ({ status: 1 })
      }),
    /cargo build --release/u
  );
});
