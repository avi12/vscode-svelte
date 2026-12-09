// How the swapper words what a batch did and how long it took

import path from "node:path";
import { performance } from "node:perf_hooks";

import type { HostModule } from "#runtime/host/module-graph.ts";

/** E.g. `2 modules (lib/a.ts, lib/b.ts)`. */
export function describeModules({ root, modules }: { root: string; modules: Set<HostModule> }) {
  const files = [...modules].map(module => path.relative(root, module.file).split(path.sep).join("/")).sort();
  const noun = files.length === 1 ? "module" : "modules";
  return `${files.length} ${noun} (${files.join(", ")})`;
}

/** The whole milliseconds since `startedAt`. */
export function elapsedMilliseconds(startedAt: number) {
  return Math.round(performance.now() - startedAt);
}
