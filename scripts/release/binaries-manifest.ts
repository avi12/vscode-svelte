import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { PLATFORM_TARGETS } from "#shared/native/platforms.ts";

/** What each release asset is named after. */
const ASSET_PREFIX = "vscode-svelte";

/** The release asset of one target at one version, as the install script downloads it. */
export function assetName({ target, version }: { target: string; version: string }) {
  return `${ASSET_PREFIX}-${target}-${version}.tgz`;
}

/**
 * The `binaries.json` of a release: its version, and each target's asset with the sha256 and size of the archive in
 * `folder`, so the install script can verify what it downloads and npm's provenance covers the hashes.
 *
 * @example
 * const manifest = binariesManifest({ version: "1.2.3", folder: "release-assets" });
 * @throws {Error} When a target's archive is missing: the release would not run there.
 */
export function binariesManifest({ version, folder }: { version: string; folder: string }) {
  const assets = Object.fromEntries(
    PLATFORM_TARGETS.map(target => {
      const file = assetName({
        target,
        version
      });
      let bytes: Buffer;
      try {
        bytes = readFileSync(path.join(folder, file));
      } catch {
        throw new Error(`No ${file} in ${folder}, so the release would not run on ${target}`);
      }

      return [
        target,
        {
          file,
          sha256: createHash("sha256").update(bytes).digest("hex"),
          size: bytes.length
        }
      ];
    })
  );
  return {
    version,
    assets
  };
}

/** Writes `binaries.json`: `node scripts/release/binaries-manifest.ts <version> <archives folder> <output file>`. */
function main([version, folder, output]: (string | undefined)[]) {
  if (version === undefined || folder === undefined || output === undefined) {
    throw new Error("Usage: binaries-manifest.ts <version> <archives folder> <output file>");
  }

  const manifest = binariesManifest({
    version,
    folder
  });
  writeFileSync(output, `${JSON.stringify(manifest, null, 2)}\n`);
}

if (import.meta.main) {
  main(process.argv.slice(2));
}
