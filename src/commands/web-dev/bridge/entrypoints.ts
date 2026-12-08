// The extension's files as the web extension host names them
import { realpathSync } from "node:fs";

import { discoverEntrypoints, HostTarget } from "#runtime/entrypoints/discover.cjs";
import type * as runner from "#runtime/native/options.cjs";

/** The file's real path, with `/`. */
export function portable(file: string) {
  return realpathSync.native(file).replaceAll("\\", "/");
}

/** The host entrypoints of the web extension host there are now. */
export function hostEntrypoints({ root, entrypointsFolder, pageEntry }: runner.LoaderOptions) {
  const { hosts } = discoverEntrypoints({
    root,
    folder: entrypointsFolder,
    pageEntry,
    host: HostTarget.WEB
  });
  return hosts.map(({ name, file }) => ({
    name,
    file: portable(file)
  }));
}
