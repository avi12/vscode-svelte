import { discoverEntrypoints } from "#runtime/entrypoints/discover.cjs";

import { ENTRYPOINTS_FOLDER, PAGE_ENTRY } from "./protocol.ts";

/** The host entrypoints and webview pages of the extension in `root`. */
export function entrypointsOf(root: string) {
  return discoverEntrypoints({
    root,
    folder: ENTRYPOINTS_FOLDER,
    pageEntry: PAGE_ENTRY
  });
}
