import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { imageSizeAttributes } from "./image-size.ts";

function pngHeader({ width, height }: { width: number; height: number }) {
  const bytes = Buffer.alloc(24);
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return `data:image/png;base64,${bytes.toString("base64")}`;
}

describe("imageSizeAttributes", () => {
  it("reads a PNG size from its header", () => {
    assert.equal(
      imageSizeAttributes(
        pngHeader({
          width: 64,
          height: 32
        })
      ),
      ' width="64" height="32"'
    );
  });

  it("narrows a wide PNG, keeping its shape", () => {
    assert.equal(
      imageSizeAttributes(
        pngHeader({
          width: 640,
          height: 320
        })
      ),
      ' width="320" height="160"'
    );
  });

  it("reads an SVG size", () => {
    assert.equal(
      imageSizeAttributes(`data:image/svg+xml;base64,${btoa('<svg width="10" height="20"/>')}`),
      ' width="10" height="20"'
    );
  });

  it("leaves a truncated or unknown image alone", () => {
    assert.equal(imageSizeAttributes("data:image/png;base64,AAAA"), "");
    assert.equal(imageSizeAttributes("data:image/webp;base64,AAAA"), "");
  });
});

describe("imageSizeAttributes of the other rasters", () => {
  it("reads a BMP, a WebP of each kind and the largest frame of an ICO", () => {
    const bmp = Buffer.alloc(30);
    bmp.writeInt32LE(40, 18);
    bmp.writeInt32LE(-20, 22);
    assert.equal(imageSizeAttributes(`data:image/bmp;base64,${bmp.toString("base64")}`), ' width="40" height="20"');

    const lossy = Buffer.alloc(30);
    lossy.write("VP8 ", 12, "ascii");
    lossy.writeUInt16LE(50, 26);
    lossy.writeUInt16LE(30, 28);
    assert.equal(imageSizeAttributes(`data:image/webp;base64,${lossy.toString("base64")}`), ' width="50" height="30"');

    const extended = Buffer.alloc(30);
    extended.write("VP8X", 12, "ascii");
    extended.writeUIntLE(99, 24, 3);
    extended.writeUIntLE(59, 27, 3);
    assert.equal(
      imageSizeAttributes(`data:image/webp;base64,${extended.toString("base64")}`),
      ' width="100" height="60"'
    );

    const lossless = Buffer.alloc(30);
    lossless.write("VP8L", 12, "ascii");
    lossless.writeUInt32LE(70 | (40 << 14), 21);
    assert.equal(
      imageSizeAttributes(`data:image/webp;base64,${lossless.toString("base64")}`),
      ' width="71" height="41"'
    );

    const ico = Buffer.alloc(38);
    ico.writeUInt16LE(2, 4);
    ico.writeUInt8(16, 6);
    ico.writeUInt8(16, 7);
    ico.writeUInt8(0, 22);
    ico.writeUInt8(0, 23);
    assert.equal(
      imageSizeAttributes(`data:image/x-icon;base64,${ico.toString("base64")}`),
      ' width="256" height="256"'
    );
  });
});
