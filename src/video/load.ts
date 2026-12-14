// Finds and loads the native addon that decodes video: the file the environment names, else the one in this
// package's `bin/<platform>-<arch>/`
import { existsSync } from "node:fs";
import path from "node:path";

import { z } from "zod";

import { fetchPackagedBinaries, packagedFolder } from "#shared/native/package-binaries.ts";
import { ADDON_FILES } from "#shared/native/platforms.ts";

/** The environment variable that names an addon built elsewhere. */
const VIDEO_ADDON_ENV = "VSCODE_SVELTE_VIDEO_ADDON";
const ADDON_FILE = ADDON_FILES["video"] ?? "video-addon.node";

const loadedAddon = z.object({
  videoThumbnail: z.custom<(path: string, atMillis: number, maxEdge: number) => unknown>(
    value => value instanceof Function
  )
});

function candidates() {
  const named = process.env[VIDEO_ADDON_ENV];
  if (named) {
    return [named];
  }

  return [path.join(packagedFolder(), ADDON_FILE)];
}

/** The addon's functions, loaded from the first file that exists; rejects as `NotSupportedError` when none does. */
export function loadVideoAddon() {
  const isMissing = candidates().every(candidate => !existsSync(candidate));
  if (isMissing && !process.env[VIDEO_ADDON_ENV]) {
    fetchPackagedBinaries();
  }

  const [found] = candidates().filter(candidate => existsSync(candidate));
  if (found === undefined) {
    throw new DOMException(
      `The video addon is not installed: vscode-svelte's install script fetches it into the package's bin folder (run \`node node_modules/vscode-svelte/scripts/install-binaries.mjs\` to see why it did not), or build tooling/crates/video-addon and name its file in ${VIDEO_ADDON_ENV}`,
      "NotSupportedError"
    );
  }

  const holder = {
    exports: {}
  };
  process.dlopen(holder, found);
  const parsed = loadedAddon.parse(holder.exports);
  return {
    videoThumbnail: (path: string, atMillis: number, maxEdge: number) =>
      Promise.resolve(parsed.videoThumbnail(path, atMillis, maxEdge))
  };
}
