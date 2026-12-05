// Gathers what the Node bundles of a build require at run time, and ships it in a `node_modules` beside them
import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { closureOf } from "./closure.ts";
import { BinaryExtension } from "./detect.ts";
import { findDependency, MODULES_FOLDER } from "./packages.ts";
import type { ExternalDependency } from "./plugin.ts";
import { syncPackages } from "./sync.ts";

/** Marks a `node_modules` that a build wrote, which is the only kind it changes or removes. */
export const SHIPPED_MARKER = ".vscode-svelte-shipped";

/** What one `node_modules` folder of the build output holds. */
export interface Shipped {
  /** The folder, absolute. */
  folder: string;
  /** The packages the bundles require, without what those depend on. */
  names: string[];
  /** Whether it holds files that run only on some platforms. */
  isPlatformSpecific: boolean;
}

/** What {@link createShipment} works on. */
interface ShipmentOptions {
  /** The extension folder. */
  root: string;
  /** The packages the configuration names. */
  listed: readonly string[];
}

async function shipFolder({ folder, direct }: { folder: string; direct: readonly ExternalDependency[] }) {
  const modules = path.join(folder, MODULES_FOLDER);
  const marker = path.join(modules, SHIPPED_MARKER);
  const isForeign = existsSync(modules) && !existsSync(marker);
  if (direct.length === 0) {
    if (!isForeign) {
      await rm(modules, {
        recursive: true,
        force: true
      });
    }

    return undefined;
  }

  if (isForeign) {
    throw new Error(
      `${direct.map(({ name }) => name).join(", ")} ship in ${modules}, which exists and no build wrote: ` +
        "put the bundle in a folder of its own, such as out/"
    );
  }

  const placements = closureOf({
    direct,
    modules
  });
  await mkdir(modules, { recursive: true });
  await writeFile(marker, "");
  const files = await syncPackages({
    modules,
    placements,
    kept: SHIPPED_MARKER
  });
  return {
    folder: modules,
    names: [...new Set(direct.map(({ name }) => name))].toSorted(),
    isPlatformSpecific:
      placements.some(({ isForOnePlatform }) => isForOnePlatform) ||
      files.some(file => file.endsWith(BinaryExtension.ADDON))
  } satisfies Shipped;
}

/** The dependencies of one build, by the folder whose `node_modules` they go in. */
export function createShipment({ root, listed }: ShipmentOptions) {
  const folders = new Map<string, ExternalDependency[]>();
  function dependenciesIn(folder: string) {
    const known = folders.get(folder) ?? [];
    folders.set(folder, known);
    return known;
  }

  /** The configured packages no bundle imports by name, as one required by a computed name. */
  function unimported(direct: readonly ExternalDependency[]) {
    const imported = new Set(direct.map(({ name }) => name));
    return listed
      .filter(name => !imported.has(name))
      .map(name => {
        const folder = findDependency({
          name,
          from: root
        });
        if (folder === undefined) {
          throw new Error(`shippedDependencies names ${name}, which is not installed`);
        }

        return {
          name,
          folder
        };
      });
  }

  return {
    listed,
    /** What collects the dependencies of the bundles resolved from `folder`. */
    collectorFor(folder: string) {
      const direct = dependenciesIn(folder);
      return (dependency: ExternalDependency) => {
        direct.push(dependency);
      };
    },
    /** Writes each folder's `node_modules`, and removes an earlier build's where nothing is left to ship. */
    async write() {
      const written = await Promise.all(
        [...folders].map(([folder, direct]) =>
          shipFolder({
            folder,
            direct: [...direct, ...unimported(direct)]
          })
        )
      );
      return written.filter(shipped => shipped !== undefined);
    }
  };
}

/** The dependencies of one build, which its Node bundles add to. */
export type Shipment = ReturnType<typeof createShipment>;
