import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

import { PLATFORM_TARGETS } from "#shared/native/platforms.ts";

import { assetName, binariesManifest } from "./binaries-manifest.ts";

const VERSION = "4.5.6";
const folder = mkdtempSync(path.join(tmpdir(), "binaries-manifest-"));
after(() =>
  rmSync(folder, {
    recursive: true,
    force: true
  })
);

test("lists every published target with the sha256 and size of its archive", () => {
  mkdirSync(folder, { recursive: true });
  for (const target of PLATFORM_TARGETS) {
    writeFileSync(
      path.join(
        folder,
        assetName({
          target,
          version: VERSION
        })
      ),
      target
    );
  }

  const manifest = binariesManifest({
    version: VERSION,
    folder
  });
  assert.equal(manifest.version, VERSION);
  assert.deepEqual(Object.keys(manifest.assets).toSorted(), [...PLATFORM_TARGETS].toSorted());
  assert.equal(PLATFORM_TARGETS.length, 6);
  const linux = manifest.assets["linux-x64"];
  assert.equal(linux?.file, `vscode-svelte-linux-x64-${VERSION}.tgz`);
  assert.equal(linux?.sha256, createHash("sha256").update("linux-x64").digest("hex"));
  assert.equal(linux?.size, "linux-x64".length);
});

test("refuses a release with a target missing", () => {
  rmSync(
    path.join(
      folder,
      assetName({
        target: "darwin-arm64",
        version: VERSION
      })
    )
  );
  assert.throws(
    () =>
      binariesManifest({
        version: VERSION,
        folder
      }),
    /darwin-arm64/u
  );
});
