// Makes the optional package that carries one platform's prebuilt binaries, which the release publishes beside the main
// package: `bun scripts/release/platform-package.ts <platform> <arch> <folder of the built binaries> <output folder>`
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { Binary } from "#shared/native/native-binary.ts";
import { executableName, PLATFORM_BINARY_FOLDER, platformPackageName, PLATFORMS } from "#shared/native/platforms.ts";

const USAGE = "Usage: platform-package.ts <platform> <arch> <binaries folder> <output folder> <version>";

function makePackage([platform, arch, binaries, output, version]: string[]) {
  const isKnown = PLATFORMS.some(known => known.platform === platform && known.arch === arch);
  if (
    platform === undefined ||
    arch === undefined ||
    !isKnown ||
    binaries === undefined ||
    output === undefined ||
    version === undefined
  ) {
    throw new Error(USAGE);
  }

  const folder = path.resolve(output, PLATFORM_BINARY_FOLDER);
  mkdirSync(folder, { recursive: true });
  for (const name of Object.values(Binary)) {
    const file = executableName({
      name,
      platform
    });
    copyFileSync(path.resolve(binaries, file), path.join(folder, file));
  }

  const manifest = {
    name: platformPackageName({
      platform,
      arch
    }),
    version,
    description: `The prebuilt vscode-svelte dev servers for ${platform}-${arch}`,
    license: "Apache-2.0",
    os: [platform],
    cpu: [arch],
    files: [PLATFORM_BINARY_FOLDER],
    publishConfig: {
      access: "public",
      provenance: true
    }
  };
  writeFileSync(path.resolve(output, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
}

try {
  makePackage(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
