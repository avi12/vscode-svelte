// Gathers what the Node bundles of a build require at run time; `vscode-dev build ship` copies it, with all it depends
// on, into a `node_modules` beside them
import * as z from "zod";

import { runNative } from "#shared/native/native-run.ts";

import type { ExternalDependency } from "./plugin.ts";

const shippedSchema = z.array(
  z.object({
    /** The `node_modules` folder, absolute. */
    folder: z.string(),
    /** The packages the bundles require, without what those depend on. */
    names: z.array(z.string()),
    /** Whether it holds files that run only on some platforms. */
    isPlatformSpecific: z.boolean()
  })
);

/** What one `node_modules` folder of the build output holds. */
export type Shipped = z.infer<typeof shippedSchema>[number];

/** What {@link createShipment} works on. */
interface ShipmentOptions {
  /** The extension folder. */
  root: string;
  /** The packages the configuration names. */
  listed: readonly string[];
}

/** The dependencies of one build, by the folder whose `node_modules` they go in. */
export function createShipment({ root, listed }: ShipmentOptions) {
  const folders = new Map<string, ExternalDependency[]>();
  function dependenciesIn(folder: string) {
    const known = folders.get(folder) ?? [];
    folders.set(folder, known);
    return known;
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
    /**
     * Writes each folder's `node_modules`, and removes an earlier build's where nothing is left to ship.
     *
     * @throws {Error} When a dependency is missing, two versions clash, or a `node_modules` no build wrote is in the way.
     */
    async write() {
      if (folders.size === 0) {
        return [];
      }

      return runNative({
        args: ["build", "ship"],
        root,
        request: {
          root,
          listed,
          folders: [...folders].map(([folder, direct]) => ({
            folder,
            direct
          }))
        },
        schema: shippedSchema
      });
    }
  };
}

/** The dependencies of one build, which its Node bundles add to. */
export type Shipment = ReturnType<typeof createShipment>;
