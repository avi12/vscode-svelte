// Installed packages that ship TypeScript the host modules import (vscode-svelte itself). Node imports the host's
// dependencies and strips no types under `node_modules`, so each such package is mirrored outside it and its specifiers
// are aliased to the mirror. The pages need none of this, as their server compiles what is installed, nor does `build`.
// A change of the lockfile restarts the host modules, which brings the mirrors up to date
import { readFileSync } from "node:fs";
import path from "node:path";

import * as z from "zod";

import { findDependency, MODULES_FOLDER } from "#commands/build/externals/packages.ts";
import { MANIFEST_FILE } from "#shared/manifest/manifest.ts";

import { exportTargets } from "./exports.ts";
import type { Target } from "./exports.ts";
import { mirrorPackage } from "./mirror.ts";

/** The export conditions the host server resolves by. */
const CONDITIONS: ReadonlySet<string> = new Set(["node", "import", "module-sync", "default"]);
const TYPESCRIPT_SOURCE = /(?<!\.d)\.[cm]?tsx?$/u;

const dependencies = z.record(z.string(), z.string()).default({});
const manifestSchema = z.looseObject({
  dependencies,
  devDependencies: dependencies,
  peerDependencies: dependencies
});

interface Package {
  folder: string;
  targets: Target[];
}

function readManifest(folder: string) {
  return manifestSchema.parse(JSON.parse(readFileSync(path.join(folder, MANIFEST_FILE), "utf8")));
}

/** The installed packages that ship TypeScript, which the extension reaches directly or through one another. */
function sourcePackages(root: string) {
  const own = readManifest(root);
  const queue = Object.keys({
    ...own.dependencies,
    ...own.devDependencies
  }).map(name => ({
    name,
    from: root
  }));
  const found = new Map<string, Package>();
  for (const { name, from } of queue) {
    const folder = findDependency({
      name,
      from
    });
    // A linked package is outside `node_modules` already, where the server compiles it
    const isInstalled = folder?.split(path.sep).includes(MODULES_FOLDER) === true;
    const isSkipped = found.has(name) || folder === undefined || !isInstalled;
    if (isSkipped) {
      continue;
    }

    const manifest = readManifest(folder);
    const targets = exportTargets({
      folder,
      manifest,
      conditions: CONDITIONS
    });
    const isTypeScriptShipped = targets.some(([, file]) => TYPESCRIPT_SOURCE.test(file));
    if (isTypeScriptShipped) {
      found.set(name, {
        folder,
        targets
      });
      const next = Object.keys({
        ...manifest.dependencies,
        ...manifest.peerDependencies
      });
      queue.push(
        ...next.map(dependency => ({
          name: dependency,
          from: folder
        }))
      );
    }
  }
  return found;
}

/** What ends the `find` of an alias that takes its specifier exactly. */
const EXACT = "$";

/**
 * Mirrors the installed packages whose TypeScript the host modules compile.
 *
 * @returns The aliases that lead their imports to the mirrors: each exported specifier exactly (`name$`), then the
 *   package's folder, which any other path is read in and which the server watches.
 */
export function sourceAliases(root: string) {
  return [...sourcePackages(root)].flatMap(([name, { folder, targets }]) => {
    const copy = mirrorPackage({
      root,
      name,
      folder
    });
    return [
      ...targets.map(([subpath, file]) => [`${name}${subpath}${EXACT}`, path.join(copy, file)] as const),
      [name, copy] as const
    ];
  });
}
