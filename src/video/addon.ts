// The optional addon that decodes video: only an extension that imports `vscode-svelte/video` ships it
import { z } from "zod";

/** What the addon answers for one thumbnail; the same fields as intellij-svelte's `VideoThumbnail`. */
export const videoThumbnailSchema = z.object({
  png: z.instanceof(Uint8Array),
  width: z.number(),
  height: z.number(),
  videoWidth: z.number(),
  videoHeight: z.number(),
  durationMillis: z.number().optional(),
  codec: z.string().optional(),
  expectedExtension: z.string().optional()
});

/** The calls the helper makes of the addon. */
interface VideoAddon {
  /** The thumbnail of the video at `path`, at `atMillis` from its start, no larger than `maxEdge` on its longer side. */
  videoThumbnail(path: string, atMillis: number, maxEdge: number): Promise<unknown>;
}

let current: VideoAddon | undefined;

/** Tells the helper which addon decodes: the loader of the real one, or a fake of a test. */
export function useVideoAddon(addon: VideoAddon | undefined) {
  current = addon;
}

/** The addon in use; rejects as `NotSupportedError` when none is installed. */
export function videoAddon() {
  if (current === undefined) {
    throw new DOMException("The video addon is not installed for this platform", "NotSupportedError");
  }

  return current;
}
