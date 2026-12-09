// Installed packages that ship sources the dev servers have to compile: `.svelte` components for the pages, TypeScript
// for the host modules (vscode-svelte itself). The servers take what is under `node_modules` for finished JavaScript,
// so each such package is mirrored outside it and its specifiers are aliased to the mirror. `build` needs none of this:
// Vite compiles dependencies. A change of the lockfile restarts both servers, which brings the mirrors up to date
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import * as z from "zod";

import { findDependency, MODULES_FOLDER } from "#commands/build/externals/packages.ts";
import { MANIFEST_FILE } from "#shared/manifest/manifest.ts";

import { exportTargets } from "./exports.ts";
import type { Target } from "./exports.ts";
import { mirrorPackage } from "./mirror.ts";

/** Which server compiles the sources, with the export conditions its profile resolves by. */
export const SourceSide = {
  HOST: {
    conditions: new Set(["node", "import", "module-sync", "default"]),
    isCompiled: isTypeScriptShipped
  },
  PAGES: {
    conditions: new Set(["development", "browser", "svelte", "module", "import", "default"]),
    isCompiled: isSvelteShipped
  }
} as const;
type Side = (typeof SourceSide)[keyof typeof SourceSide];

const TYPESCRIPT_SOURCE = /(?<!\.d)\.[cm]?tsx?$/u;
const SVELTE_SOURCE = /\.svelte(?:\.[jt]s)?$/u;
/** The compiler and runtime itself, which Svelte's own condition does not make a library of components. */
const SVELTE_PACKAGE = "svelte";

const dependencies = z.record(z.string(), z.string()).default({});
const manifestSchema = z.looseObject({
  dependencies,
  devDependencies: dependencies,
  peerDependencies: dependencies
});
type Manifest = z.infer<typeof manifestSchema>;

interface Package {
  folder: string;
  manifest: Manifest;
  targets: Target[];
}

function readManifest(folder: string) {
  return manifestSchema.parse(JSON.parse(readFileSync(path.join(folder, MANIFEST_FILE), "utf8")));
}

/** Whether any value of `exports` is under the key `condition`, at any depth. */
function hasCondition({ value, condition }: { value: unknown; condition: string }) {
  let isFound = false;
  JSON.stringify(value, (key, next: unknown) => {
    isFound ||= key === condition;
    return next;
  });
  return isFound;
}

function isTypeScriptShipped({ targets }: Package) {
  return targets.some(([, file]) => TYPESCRIPT_SOURCE.test(file));
}

/** Marked as `svelte-package` marks a library, and holding components or rune modules. */
function isSvelteShipped({ folder, manifest }: Package) {
  const isMarked =
    typeof manifest["svelte"] === "string" ||
    hasCondition({
      value: manifest["exports"],
      condition: SVELTE_PACKAGE
    });
  return (
    isMarked &&
    readdirSync(folder, {
      recursive: true,
      encoding: "utf8"
    }).some(file => SVELTE_SOURCE.test(file) && !file.split(path.sep).includes(MODULES_FOLDER))
  );
}

/** The packages of `side` that the extension reaches, directly or through one another, by name. */
function sourcePackages({ root, side }: { root: string; side: Side }) {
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
    // A linked package is outside `node_modules` already, where the servers compile it
    const isInstalled = folder?.split(path.sep).includes(MODULES_FOLDER) === true;
    if (found.has(name) || name === SVELTE_PACKAGE || folder === undefined || !isInstalled) {
      continue;
    }

    const manifest = readManifest(folder);
    const candidate = {
      folder,
      manifest,
      targets: exportTargets({
        folder,
        manifest,
        conditions: side.conditions
      })
    };
    if (side.isCompiled(candidate)) {
      found.set(name, candidate);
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
 * Mirrors the installed packages whose sources `side` compiles.
 *
 * @returns The aliases that lead their imports to the mirrors: each exported specifier exactly (`name$`), then the
 *   package's folder, which any other path is read in and which the server watches.
 */
export function sourceAliases({ root, side }: { root: string; side: Side }) {
  return [
    ...sourcePackages({
      root,
      side
    })
  ].flatMap(([name, { folder, targets }]) => {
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

/** The same aliases as Vite's `resolve.alias`, which says "exactly" with a pattern. */
export function viteSourceAliases(aliases: ReturnType<typeof sourceAliases>) {
  return aliases.map(([find, replacement]) => ({
    find: find.endsWith(EXACT) ? new RegExp(`^${RegExp.escape(find.slice(0, -EXACT.length))}$`, "u") : find,
    replacement
  }));
}
