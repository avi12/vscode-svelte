import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

import { Binary, ensureServerBinary, refreshServerBinaries } from "./native-binary.ts";
import distribution from "./platforms.json" with { type: "json" };
import { executableName, platformPackageName } from "./platforms.ts";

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

test("prefers the binary of the platform package over a build", () => {
  const { platform, arch } = process;
  const packageFolder = mkdtempSync(path.join(tmpdir(), "vscode-hot-platform-"));
  const packaged = path.join(
    packageFolder,
    "bin",
    executableName({
      name: "vscode-web",
      platform
    })
  );
  mkdirSync(path.dirname(packaged), { recursive: true });
  writeFileSync(packaged, "");
  const manifest = path.join(packageFolder, "package.json");
  const found = ensureServerBinary({
    name: "vscode-web",
    env: {},
    workspace,
    resolve(specifier) {
      assert.equal(
        specifier,
        `${platformPackageName({
          platform,
          arch
        })}/package.json`
      );
      return manifest;
    },
    cargo: () => assert.fail("built")
  });
  assert.equal(found, packaged);
  rmSync(packageFolder, {
    recursive: true,
    force: true
  });
});

test("the platform packages carry every binary", () => {
  assert.deepEqual(distribution.binaries.toSorted(), Object.values(Binary).toSorted());
});

test("names the platform package when a published install has no binary", () => {
  const bare = mkdtempSync(path.join(tmpdir(), "vscode-hot-bare-"));
  assert.throws(
    () =>
      ensureServerBinary({
        env: {},
        workspace: bare,
        resolve() {
          throw new Error("not found");
        },
        cargo: () => assert.fail("built")
      }),
    /install vscode-svelte-[a-z0-9]+-[a-z0-9]+ \(an optional dependency/u
  );
  rmSync(bare, {
    recursive: true,
    force: true
  });
});

test("builds a linked checkout's binaries anew, and refuses stale ones when it cannot", () => {
  const built: string[][] = [];
  function resolve(): never {
    throw new Error("not found");
  }
  refreshServerBinaries({
    env: {
      VSCODE_SVELTE_HOT: "named"
    },
    workspace,
    resolve,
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
        resolve,
        cargo: () => ({ status: 1 })
      }),
    /cargo build --release/u
  );
});
