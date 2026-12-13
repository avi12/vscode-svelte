import assert from "node:assert/strict";
import { test } from "node:test";

import { recordFileReads } from "#runtime/shared/file-reads.ts";

import { useVideoAddon } from "./addon.ts";
import { videoDocumentation, videoImage, videoPreview } from "./video.ts";

const PNG = new Uint8Array([137, 80, 78, 71]);
const CLIP_SECONDS = 83.5;
const AT_SECONDS = 2;
const SIZE = 64;
const FILE = process.platform === "win32" ? "C:/clips/intro.mp4" : "/clips/intro.mp4";

function install() {
  const log: string[] = [];
  useVideoAddon({
    async videoThumbnail(path, atMillis, maxEdge) {
      log.push(`${path} ${atMillis} ${maxEdge}`);

      if (path.endsWith("notes.txt")) {
        throw new DOMException(`${path} is no video`, "NotSupportedError");
      }

      return {
        png: PNG,
        width: 64,
        height: 36,
        videoWidth: 1920,
        videoHeight: 1080,
        durationMillis: CLIP_SECONDS * 1000,
        codec: "H.264"
      };
    }
  });
  return log;
}

test("a video's picture is the png a preview takes, with its length and codec", async () => {
  const log = install();
  const preview = await videoPreview(FILE, {
    at: AT_SECONDS,
    size: SIZE
  });
  assert.equal(preview.image.png, Buffer.from(PNG).toString("base64"));
  assert.deepEqual(
    preview.image,
    await videoImage(FILE, {
      at: AT_SECONDS,
      size: SIZE
    })
  );
  assert.equal(preview.duration, CLIP_SECONDS);
  assert.equal(preview.codec, "H.264");
  assert.deepEqual([preview.width, preview.height], [1920, 1080]);
  assert.ok(log[0]?.endsWith(` 2000 ${SIZE}`));
});

test("the documentation shows the frame with its length, size and codec", async () => {
  install();
  const html = await videoDocumentation(FILE);
  assert.match(html, /^<img src="data:image\/png;base64,[A-Za-z0-9+/=]+">/u);
  assert.match(html, /1:24 &middot; 1920x1080 &middot; H\.264/u);
});

test("a file that is no video rejects naming the file, and a relative path is refused", async () => {
  install();
  await assert.rejects(
    videoPreview("/notes.txt"),
    error => error instanceof DOMException && error.name === "NotSupportedError" && error.message.includes("notes.txt")
  );
  await assert.rejects(videoPreview("clips/intro.mp4"), error => error instanceof DOMException);
});

test("inside a recording, the helper names the video as a file the code read", async () => {
  install();
  const { files } = await recordFileReads(() => videoImage(FILE));
  assert.equal(files.size, 1);
  const outside = await recordFileReads(async () => 1);
  assert.equal(outside.files.size, 0);
});

// The real decoder: needs the built addon (`cargo build --release -p video-addon`, its file in VSCODE_SVELTE_VIDEO_ADDON)
// and intellij-svelte's 2.8 KB fixture (VSCODE_SVELTE_VIDEO_FIXTURE); skipped without both
const REAL_ADDON = process.env["VSCODE_SVELTE_VIDEO_ADDON"];
const REAL_FIXTURE = process.env["VSCODE_SVELTE_VIDEO_FIXTURE"];

test(
  "the system decodes a real MP4 into a thumbnail, off the host's thread",
  { skip: !REAL_ADDON || !REAL_FIXTURE },
  async () => {
    useVideoAddon(undefined);
    const preview = await videoPreview(REAL_FIXTURE ?? "");
    assert.ok(preview.width > 0 && preview.height > 0);
    assert.ok(Buffer.from(preview.image.png, "base64").subarray(1, 4).toString() === "PNG");
  }
);
