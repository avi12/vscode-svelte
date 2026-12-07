// Bundles each entrypoint beside the host modules and pages into one file of its own, for `build` and, with what swaps
// it into an open notebook or preview, for `dev`
import { SideKind } from "#shared/side-entries.ts";

import type { SideBuild } from "./builders/file.ts";
import { buildNode } from "./builders/node.ts";
import { buildPreview } from "./builders/preview.ts";
import { buildRenderer } from "./builders/renderer.ts";
import { buildTypeScriptPlugin } from "./builders/typescript-plugin.ts";
import type { BuildRecord } from "./plugins.ts";

const BUILDERS = {
  [SideKind.RENDERER]: buildRenderer,
  [SideKind.PREVIEW]: buildPreview,
  [SideKind.SERVER]: buildNode,
  [SideKind.WORKER]: buildNode,
  [SideKind.TYPESCRIPT_PLUGIN]: buildTypeScriptPlugin
} as const;

/** Bundles the entries in parallel; returns what they were made from and what was written. */
export async function bundleSideEntries(run: SideBuild) {
  const record: BuildRecord = {
    inputs: new Set(),
    outputs: new Set()
  };
  const signals: string[] = [];
  await Promise.all(
    run.entries.map(entry =>
      BUILDERS[entry.kind]({
        ...run,
        entry,
        record,
        signals
      })
    )
  );
  return {
    inputs: [...record.inputs],
    outputs: [...record.outputs],
    signals
  };
}
