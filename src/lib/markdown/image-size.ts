const SVG_URI = /^data:image\/svg\+xml;base64,(?<payload>[A-Za-z0-9+/=]+)$/u;
const SVG_WIDTH = /<svg\b[^>]*?\swidth="(?<size>\d+(?:\.\d+)?)"/u;
const SVG_HEIGHT = /<svg\b[^>]*?\sheight="(?<size>\d+(?:\.\d+)?)"/u;
const MARKDOWN_IMAGE = /!\[(?<alt>[^\]]*)\]\((?<uri>data:[^)\s]+)\)/gu;
const RASTER_URI =
  /^data:image\/(?<kind>png|gif|bmp|webp|x-icon|vnd\.microsoft\.icon);base64,(?<payload>[A-Za-z0-9+/=]+)$/u;
const MAX_IMAGE_WIDTH = 320;
const PNG_WIDTH_OFFSET = 16;
const PNG_HEIGHT_OFFSET = 20;
const PNG_HEADER_LENGTH = 24;
const GIF_WIDTH_OFFSET = 6;
const GIF_HEIGHT_OFFSET = 8;
const GIF_HEADER_LENGTH = 10;
const BMP_WIDTH_OFFSET = 18;
const BMP_HEIGHT_OFFSET = 22;
const BMP_HEADER_LENGTH = 26;
const ICO_COUNT_OFFSET = 4;
const ICO_FIRST_ENTRY = 6;
const ICO_ENTRY_LENGTH = 16;
const ICO_FULL_SIZE = 256;
const WEBP_HEADER_LENGTH = 30;
const WEBP_KIND_OFFSET = 12;
const WEBP_KIND_LENGTH = 4;
const WEBP_LOSSY_WIDTH_OFFSET = 26;
const WEBP_LOSSY_HEIGHT_OFFSET = 28;
const WEBP_EXTENDED_WIDTH_OFFSET = 24;
const WEBP_EXTENDED_HEIGHT_OFFSET = 27;
const WEBP_EXTENDED_LENGTH = 3;
const WEBP_LOSSY_MASK = 0x3fff;
const WEBP_LOSSLESS_BITS = 14;

interface Size {
  width: number;
  height: number;
}

function pngSize(bytes: Buffer) {
  return bytes.length < PNG_HEADER_LENGTH
    ? undefined
    : {
        width: bytes.readUInt32BE(PNG_WIDTH_OFFSET),
        height: bytes.readUInt32BE(PNG_HEIGHT_OFFSET)
      };
}

function gifSize(bytes: Buffer) {
  return bytes.length < GIF_HEADER_LENGTH
    ? undefined
    : {
        width: bytes.readUInt16LE(GIF_WIDTH_OFFSET),
        height: bytes.readUInt16LE(GIF_HEIGHT_OFFSET)
      };
}

function bmpSize(bytes: Buffer) {
  return bytes.length < BMP_HEADER_LENGTH
    ? undefined
    : {
        width: bytes.readInt32LE(BMP_WIDTH_OFFSET),
        height: Math.abs(bytes.readInt32LE(BMP_HEIGHT_OFFSET))
      };
}

// the largest frame of the icon: an entry's 0 means 256
function icoSize(bytes: Buffer) {
  const count = bytes.length < ICO_FIRST_ENTRY ? 0 : bytes.readUInt16LE(ICO_COUNT_OFFSET);
  const sizes: Size[] = [];
  for (let index = 0; index < count; index++) {
    const entry = ICO_FIRST_ENTRY + index * ICO_ENTRY_LENGTH;
    if (entry + 2 > bytes.length) {
      break;
    }

    sizes.push({
      width: bytes.readUInt8(entry) || ICO_FULL_SIZE,
      height: bytes.readUInt8(entry + 1) || ICO_FULL_SIZE
    });
  }

  return sizes.toSorted((left, right) => right.width - left.width)[0];
}

function webpSize(bytes: Buffer) {
  if (bytes.length < WEBP_HEADER_LENGTH) {
    return undefined;
  }

  const kind = bytes.toString("ascii", WEBP_KIND_OFFSET, WEBP_KIND_OFFSET + WEBP_KIND_LENGTH);
  if (kind === "VP8 ") {
    return {
      width: bytes.readUInt16LE(WEBP_LOSSY_WIDTH_OFFSET) & WEBP_LOSSY_MASK,
      height: bytes.readUInt16LE(WEBP_LOSSY_HEIGHT_OFFSET) & WEBP_LOSSY_MASK
    };
  }

  if (kind === "VP8X") {
    return {
      width: 1 + bytes.readUIntLE(WEBP_EXTENDED_WIDTH_OFFSET, WEBP_EXTENDED_LENGTH),
      height: 1 + bytes.readUIntLE(WEBP_EXTENDED_HEIGHT_OFFSET, WEBP_EXTENDED_LENGTH)
    };
  }

  if (kind === "VP8L") {
    const bits = bytes.readUInt32LE(21);
    return {
      width: 1 + (bits & ((1 << WEBP_LOSSLESS_BITS) - 1)),
      height: 1 + ((bits >>> WEBP_LOSSLESS_BITS) & ((1 << WEBP_LOSSLESS_BITS) - 1))
    };
  }

  return undefined;
}

const RASTER_READERS = new Map<string, (bytes: Buffer) => Size | undefined>([
  ["png", pngSize],
  ["gif", gifSize],
  ["bmp", bmpSize],
  ["webp", webpSize],
  ["x-icon", icoSize],
  ["vnd.microsoft.icon", icoSize]
]);

function rasterSize({ kind, payload }: { kind: string; payload: string }) {
  return RASTER_READERS.get(kind)?.(Buffer.from(payload, "base64"));
}

function fitted({ width, height }: { width: number; height: number }) {
  if (!(width > 0 && height > 0)) {
    return "";
  }

  const scale = Math.min(1, MAX_IMAGE_WIDTH / width);
  return ` width="${Math.round(width * scale)}" height="${Math.round(height * scale)}"`;
}

/**
 * The `width` and `height` attributes of an `<img>` of an SVG, PNG, GIF, BMP, ICO (its largest frame) or WebP data URI, as the image says of itself (the header of a raster) and narrowed (keeping
 * its shape) to fit a popup: a popup is laid out before an image has loaded, so an image of unknown size leaves it too
 * short and clips the text below. Empty for any other image.
 *
 * @example
 * imageSizeAttributes(`data:image/svg+xml;base64,${btoa('<svg width="64" height="64"/>')}`); // ' width="64" height="64"'
 */
export function imageSizeAttributes(uri: string) {
  const raster = RASTER_URI.exec(uri)?.groups;
  if (raster !== undefined) {
    const size = rasterSize({
      kind: raster["kind"] ?? "",
      payload: raster["payload"] ?? ""
    });
    return size === undefined ? "" : fitted(size);
  }

  const payload = SVG_URI.exec(uri)?.groups?.["payload"];
  if (payload === undefined) {
    return "";
  }

  const svg = Buffer.from(payload, "base64").toString("utf8");
  return fitted({
    width: Number(SVG_WIDTH.exec(svg)?.groups?.["size"]),
    height: Number(SVG_HEIGHT.exec(svg)?.groups?.["size"])
  });
}

/**
 * The markdown with each data-URI image written as an `<img>` that carries its width and height; the markdown must
 * then be rendered with HTML supported.
 */
export function sizedImages(markdown: string) {
  return markdown.replaceAll(
    MARKDOWN_IMAGE,
    (_whole, alt: string, uri: string) => `<img src="${uri}"${imageSizeAttributes(uri)} alt="${alt}">`
  );
}
