// A server or worker: one file for Node, or one script for a web worker
import { copyFileSync } from "node:fs";
import path from "node:path";

import * as z from "zod";

import { externalsPlugin } from "#commands/build/externals/plugin.ts";
import { ModuleFormat } from "#commands/build/format.ts";
import { nodeBuiltinsPlugin } from "#commands/build/node-builtins.ts";
import { readManifest } from "#shared/manifest/manifest.ts";

import { buildFile } from "./file.ts";
import type { EntryBuild } from "./file.ts";

const entriesSchema = z.looseObject({
  main: z.unknown().optional(),
  browser: z.unknown().optional()
});

/** What a web worker asks the file by: VS Code serves a script as one only under this ending. */
const SCRIPT_SUFFIX = ".js";

/** One script a web worker runs, which holds all it needs, also written under {@link SCRIPT_SUFFIX}. */
async function buildWorkerScript(build: EntryBuild) {
  const { root, entry, record } = build;
  await buildFile({
    ...build,
    input: entry.file,
    fileName: path.posix.basename(entry.output),
    format: ModuleFormat.IIFE,
    plugins: [nodeBuiltinsPlugin(root)]
  });
  const copy = `${entry.output}${SCRIPT_SUFFIX}`;
  copyFileSync(path.join(root, entry.output), path.join(root, copy));
  record.outputs.add(copy);
}

/** Builds for Node, or for a web worker where the extension runs in one. */
export function buildNode(build: EntryBuild) {
  const { root, config, entry, shipment, isWeb } = build;
  const { main, browser } = readManifest({
    folder: root,
    schema: entriesSchema
  });
  const isBrowserOnly = main === undefined && browser !== undefined;
  if (isWeb || isBrowserOnly) {
    return buildWorkerScript(build);
  }

  // Server and worker folders share their parent's `node_modules`
  const shipsTo = path.dirname(path.join(root, path.posix.dirname(entry.output)));
  const externals = externalsPlugin({
    listed: config.shippedDependencies,
    ...(shipment === undefined ? {} : { collect: shipment.collectorFor(shipsTo) })
  });
  return buildFile({
    ...build,
    input: build.entry.file,
    fileName: path.posix.basename(build.entry.output),
    format: ModuleFormat.CJS,
    plugins: [externals]
  });
}
