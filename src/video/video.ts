// Thumbnails of video files, with the same names and shapes as intellij-svelte's `web-apis/devices` so plugin code
// ports unchanged. The system's own decoder reads the file off the extension host's thread; the kind of file is read
// from its content, never its extension. A preview made of a video is redrawn when the file changes: the helpers name
// the file to the editor previews that asked
import path from "node:path";
import { fileURLToPath } from "node:url";

import { noteFileRead } from "#runtime/shared/file-reads.ts";

import { videoAddon, videoThumbnailSchema } from "./addon.ts";

const MILLIS_PER_SECOND = 1000;
const DEFAULT_SIZE = 320;
const DOCUMENTATION_SIZE = 480;
const SECONDS_PER_MINUTE = 60;
const CLOCK_DIGITS = 2;

/** What a video preview is asked for. */
export interface VideoPreviewOptions {
  /** The time of the picture in seconds from the start; the first frame by default. */
  at?: number;
  /** The most pixels the picture has on its longer side; 320 by default. */
  size?: number;
}

/** A video's thumbnail and what the system knows of the video. */
export interface VideoPreview {
  /** The thumbnail as base64 PNG; `Uri.parse(`data:image/png;base64,${png}`)` is an `EditorPreview` image. */
  image: { png: string };
  /** The thumbnail's size in pixels. */
  thumbnail: {
    width: number;
    height: number;
  };
  /** The video's size in pixels. */
  width: number;
  height: number;
  /** How long it plays, in seconds, when the decoder says. */
  duration?: number;
  /** The codec, such as `H.264`, when the decoder says. */
  codec?: string;
}

const warned = new Set<string>();

function filePath(file: string) {
  const local = file.startsWith("file:") ? fileURLToPath(file) : file;
  if (!path.isAbsolute(local)) {
    throw new DOMException(`The video "${file}" is not an absolute path or a file: URL`, "NotSupportedError");
  }

  return local;
}

// The content decides how a file is read; a wrong extension is said once so the author can fix the name
function warnAboutExtension({ file, expected }: { file: string; expected: string }) {
  if (warned.has(file)) {
    return;
  }

  warned.add(file);
  const extension = path.extname(file).slice(1);
  console.warn(
    `The video "${file}" is named .${extension} but its content is .${expected}; the preview works from the content. Rename it to .${expected}.`
  );
}

/**
 * The thumbnail of a video file and its facts: the picture at a time (the first frame by default), the video's size,
 * length and codec. Cached until the file changes. Inside an editor preview's `find`, the file is recorded as the
 * preview's dependency, so an edit of the video draws it again.
 *
 * @param file - An absolute path or a `file:` URL.
 * @param options - The time of the picture and its size.
 * @throws {DOMException} `NotSupportedError` naming the file when it is no video, or when the system has no decoder.
 * @example
 *   const { image, duration } = await videoPreview("/clips/intro.mp4", { at: 2 });
 *   const icon = Uri.parse(`data:image/png;base64,${image.png}`);
 */
export async function videoPreview(file: string, options: VideoPreviewOptions = {}) {
  const { size = DEFAULT_SIZE } = options;
  const resolved = filePath(file);
  noteFileRead(resolved);
  const thumbnail = videoThumbnailSchema.parse(
    await videoAddon().videoThumbnail(resolved, Math.round((options.at ?? 0) * MILLIS_PER_SECOND), size)
  );
  if (thumbnail.expectedExtension !== undefined) {
    warnAboutExtension({
      file: resolved,
      expected: thumbnail.expectedExtension
    });
  }

  return {
    image: {
      png: Buffer.from(thumbnail.png).toString("base64")
    },
    thumbnail: {
      width: thumbnail.width,
      height: thumbnail.height
    },
    width: thumbnail.videoWidth,
    height: thumbnail.videoHeight,
    ...(thumbnail.durationMillis === undefined ? {} : { duration: thumbnail.durationMillis / MILLIS_PER_SECOND }),
    ...(thumbnail.codec === undefined ? {} : { codec: thumbnail.codec })
  } satisfies VideoPreview;
}

/**
 * The picture of a video as `{ png }`.
 *
 * @param file - An absolute path or a `file:` URL.
 * @param options - The time of the picture and its size.
 * @example
 *   const { png } = await videoImage("/clips/intro.mp4");
 */
export async function videoImage(file: string, options: VideoPreviewOptions = {}) {
  const { image } = await videoPreview(file, options);
  return image;
}

function clock(seconds: number) {
  const whole = Math.round(seconds);
  const minutes = Math.floor(whole / SECONDS_PER_MINUTE);
  const rest = String(whole % SECONDS_PER_MINUTE).padStart(CLOCK_DIGITS, "0");
  return `${minutes}:${rest}`;
}

/**
 * The HTML of a hover for a video: the frame larger than a thumbnail, then its length (`1:23`), size (`1920x1080`)
 * and codec, each when the system says. Put it in a `MarkdownString` with `supportHtml`.
 *
 * @param file - An absolute path or a `file:` URL.
 * @param options - The time of the picture; its size is 480 pixels unless `size` says otherwise.
 * @example
 *   const html = await videoDocumentation("/clips/intro.mp4");
 */
export async function videoDocumentation(file: string, options: VideoPreviewOptions = {}) {
  const { image, duration, width, height, codec } = await videoPreview(file, {
    size: DOCUMENTATION_SIZE,
    ...options
  });
  const facts = [duration === undefined ? undefined : clock(duration), `${width}x${height}`, codec].filter(
    fact => fact !== undefined
  );
  return `<img src="data:image/png;base64,${image.png}"><p>${facts.join(" &middot; ")}</p>`;
}
