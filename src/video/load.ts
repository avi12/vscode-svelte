// Finds and loads the native addon that decodes video: the file the environment names, else the one in this
// platform's optional package
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import { z } from "zod";

import { ADDON_FILES, PLATFORM_BINARY_FOLDER, platformPackageName } from "#shared/native/platforms.ts";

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

  const { platform, arch } = process;
  try {
    const manifest = createRequire(import.meta.url).resolve(
      `${platformPackageName({
        platform,
        arch
      })}/package.json`
    );
    return [path.join(path.dirname(manifest), PLATFORM_BINARY_FOLDER, ADDON_FILE)];
  } catch {
    return [];
  }
}

/** The addon's functions, loaded from the first file that exists; rejects as `NotSupportedError` when none does. */
export function loadVideoAddon() {
  const [file] = candidates().filter(candidate => existsSync(candidate));
  if (file === undefined) {
    const { platform, arch } = process;
    throw new DOMException(
      `The video addon is not installed: install ${platformPackageName({
        platform,
        arch
      })} (npm installs it beside vscode-svelte), or build tooling/crates/video-addon and name its file in ${VIDEO_ADDON_ENV}`,
      "NotSupportedError"
    );
  }

  const holder = {
    exports: {}
  };
  process.dlopen(holder, file);
  const parsed = loadedAddon.parse(holder.exports);
  return {
    videoThumbnail: (path: string, atMillis: number, maxEdge: number) =>
      Promise.resolve(parsed.videoThumbnail(path, atMillis, maxEdge))
  };
}
