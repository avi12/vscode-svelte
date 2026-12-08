// Lays out dependencies and everything they depend on as a `node_modules` folder Node resolves them in
import path from "node:path";

import { findDependency, MODULES_FOLDER, readPackage } from "./packages.ts";
import type { ExternalDependency } from "./plugin.ts";

/** A package to copy. */
export interface Placement {
  /** Its installed folder. */
  source: string;
  /** Where it goes, absolute. */
  target: string;
  /** Whether it declares the platforms it runs on. */
  isForOnePlatform: boolean;
}

/** The dependencies of the package in `folder` that are installed; a missing required one throws. */
function dependenciesOf(folder: string) {
  const { dependencies, optionalDependencies, peerDependencies } = readPackage(folder);
  const names = Object.keys({
    ...peerDependencies,
    ...dependencies,
    ...optionalDependencies
  });
  return names.flatMap(name => {
    const found = findDependency({
      name,
      from: folder
    });
    if (found !== undefined) {
      return [
        {
          name,
          folder: found
        }
      ];
    }

    const isRequired = Object.hasOwn(dependencies, name) && !Object.hasOwn(optionalDependencies, name);
    if (isRequired) {
      throw new Error(`${name}, a dependency of ${folder}, is not installed`);
    }

    return [];
  });
}

/** The `node_modules` folders Node searches from the package at `target`, up to the one at `top`. */
function searchedFrom({ target, top }: { target: string; top: string }) {
  const searched: string[] = [];
  let current = target;
  while (current !== top && current !== path.dirname(current)) {
    if (path.basename(current) !== MODULES_FOLDER) {
      searched.push(path.join(current, MODULES_FOLDER));
    }

    current = path.dirname(current);
  }
  return [...searched, top];
}

/**
 * Where each package goes under `modules`: at its top, or inside the package that depends on it when another version of
 * it already has the name there.
 */
export function closureOf({ direct, modules }: { direct: readonly ExternalDependency[]; modules: string }) {
  const placed = new Map<string, string>();
  const queue: Placement[] = [];
  function place({ source, target }: { source: string; target: string }) {
    placed.set(target, source);
    const { os, cpu } = readPackage(source);
    queue.push({
      source,
      target,
      isForOnePlatform: os !== undefined || cpu !== undefined
    });
  }

  for (const { name, folder } of direct) {
    const target = path.join(modules, name);
    const taken = placed.get(target);
    const isConflict = taken !== undefined && taken !== folder;
    if (isConflict) {
      throw new Error(`The bundles require two copies of ${name}, ${taken} and ${folder}: install one version of it`);
    }

    if (taken === undefined) {
      place({
        source: folder,
        target
      });
    }
  }

  // The queue grows while it is walked, so a package's dependencies are placed before theirs are
  for (const { source, target } of queue) {
    for (const { name, folder } of dependenciesOf(source)) {
      const visible = searchedFrom({
        target,
        top: modules
      })
        .map(searched => placed.get(path.join(searched, name)))
        .find(found => found !== undefined);
      if (visible === folder) {
        continue;
      }

      place({
        source: folder,
        target: path.join(visible === undefined ? modules : path.join(target, MODULES_FOLDER), name)
      });
    }
  }
  return queue;
}
